// The one shell-command walker for the PreToolUse gates. `shellCommands` splits a Bash command into the simple
// commands it would run, following cd/pushd, subshells, wrappers (command, env, sudo, xargs, timeout), `bash -c`,
// eval, text piped or heredoc'd into a shell, and `$(…)` inside double quotes. Two readers sit on it:
// `gitTarget` (commit-gate, stash-gate: the directory a git subcommand runs in) and `mergeTargets`
// (merge-review-gate, card-gate-merge: the PRs a command would merge).
import { spawnSync } from "node:child_process";
import { basename, join, resolve } from "node:path";
import { homedir } from "node:os";

function expand(raw) {
  return raw === "~" || raw.startsWith("~/") ? join(homedir(), raw.slice(1)) : raw;
}

// Shell segments (split at &&, ||, ;, |, &, newline, backtick, subshell parens) with quotes respected:
// `{ words, open, close, piped, docs, subs }`. `docs` are the heredocs the segment opens (`{ body }`, data unless a
// shell reads them); `subs` are the command substitutions inside its double-quoted words, which the shell runs.
function splitSegments(command) {
  const out = [];
  let words = [], word = "", has = false, open = 0, close = 0, docs = [], subs = [];
  const heredocs = []; // opened, body starts after the next newline
  let pipeNext = false; // the next pushed segment reads the previous one's output
  const endWord = () => { if (has) words.push(word); word = ""; has = false; };
  const endSeg = () => {
    endWord();
    if (words.length || open || close) { out.push({ words, open, close, piped: pipeNext, docs, subs }); pipeNext = false; }
    words = []; open = 0; close = 0; docs = []; subs = [];
  };
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (ch === "'") { const j = command.indexOf("'", i + 1); const end = j < 0 ? command.length : j; word += command.slice(i + 1, end); has = true; i = end; }
    else if (ch === '"') {
      has = true; i++;
      for (; i < command.length && command[i] !== '"'; i++) {
        let end = -1;
        if (command[i] === "$" && command[i + 1] === "(") {
          let depth = 1; end = i + 2;
          for (; end < command.length && depth; end++) depth += command[end] === "(" ? 1 : command[end] === ")" ? -1 : 0;
          subs.push(command.slice(i + 2, end - 1)); end--;
        } else if (command[i] === "`") {
          end = command.indexOf("`", i + 1);
          if (end > 0) subs.push(command.slice(i + 1, end));
        }
        if (end > 0) { word += command.slice(i, end + 1); i = end; continue; }
        if (command[i] === "\\" && i + 1 < command.length) i++;
        word += command[i];
      }
    }
    else if (ch === "\\" && command[i + 1] === "\n") i++; // line continuation
    else if (ch === "\\" && i + 1 < command.length) { word += command[++i]; has = true; }
    else if (ch === "#" && !has) { while (i < command.length && command[i] !== "\n") i++; i--; }
    else if (ch === "<" && command.startsWith("<<<", i)) { endWord(); words.push("<<<"); i += 2; } // here-string: the next word is the text
    else if (ch === "<" && command[i + 1] === "<") {
      const m = /^<<-?\s*(?:'([^']*)'|"([^"]*)"|([^\s;&|()<>]+))/.exec(command.slice(i));
      if (m) { const doc = { delim: m[1] ?? m[2] ?? m[3], body: "" }; heredocs.push(doc); docs.push(doc); endWord(); i += m[0].length - 1; }
    }
    else if (/\s/.test(ch)) {
      if (ch === "\n") {
        endSeg();
        for (const doc of heredocs.splice(0)) {
          let j = i + 1;
          const lines = [];
          while (j < command.length) {
            let e = command.indexOf("\n", j); if (e < 0) e = command.length;
            const line = command.slice(j, e);
            j = e + 1;
            if (line.trim() === doc.delim) break;
            lines.push(line);
          }
          doc.body = lines.join("\n");
          i = j - 1;
        }
      } else endWord();
    }
    else if (ch === ";" || ch === "|" || ch === "&" || ch === "`") {
      endSeg();
      if (ch !== "`" && command[i + 1] === ch) i++;
      else if (ch === "|") pipeNext = true;
    }
    else if (ch === "(") { endSeg(); open++; }
    else if (ch === ")") { endSeg(); out.push({ words: [], open: 0, close: 1, piped: false, docs: [], subs: [] }); }
    else { word += ch; has = true; }
  }
  endSeg();
  return out;
}

// Words that sit before the real command and are skipped; the value is the set of
// options that take a separate value (`sudo -u me`, `env -C dir`, `xargs -n 1`).
const LEADERS = {
  "!": [], "{": [], "}": [], if: [], while: [], until: [], then: [], do: [], else: [], elif: [],
  time: [], command: [], exec: [], builtin: [], nohup: [],
  sudo: ["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T", "-U"],
  env: ["-C", "-u", "-S"],
  timeout: ["-s", "-k"],
  xargs: ["-n", "-I", "-P", "-L", "-s", "-d", "-E", "-a"],
  nice: ["-n"],
};
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh"]);
const ASSIGN = /^([A-Za-z_]\w*)=(.*)$/s;

// Every simple command a Bash command line would run, in order, as `{ words, cwd, env, lead }`: `words` with leading
// control words, wrappers and VAR=value stripped, `cwd` where the walk has reached, `env` the variables assigned or
// exported in the line, `lead` the words stripped from its front. A command nested in `bash -c`, eval, `env -S`,
// a shell's stdin or `"$(…)"` is listed too.
// Quoted text is one word, so a command that only mentions another (`grep 'git commit'`) lists as itself alone.
export function shellCommands(command, baseCwd, depth = 0, inherited = {}) {
  const out = [];
  let cur = baseCwd;
  const stack = [];
  const exported = { ...inherited };
  let chain = ""; // text of the segments piped into the current one
  const nest = (text, dir) => { if (text && depth < 3) out.push(...shellCommands(text, dir, depth + 1, exported)); };
  for (const seg of splitSegments(String(command))) {
    if (!seg.piped) chain = "";
    for (let k = 0; k < seg.open; k++) stack.push(cur);
    for (const sub of seg.subs) nest(sub, cur);
    let w = seg.words;
    const env = { ...exported };
    // strip leaders (control words, wrappers and their options, VAR=value)
    for (;;) {
      if (!w.length) break;
      const a = ASSIGN.exec(w[0]);
      if (a) { env[a[1]] = a[2]; w = w.slice(1); continue; }
      const lead = w[0] in LEADERS ? LEADERS[w[0]] : null;
      if (!lead) break;
      const name = w[0];
      w = w.slice(1);
      while (w.length && w[0].startsWith("-") && w[0] !== "-") {
        if (name === "env" && w[0] === "-C" && w[1] !== undefined) cur = resolve(cur, expand(w[1]));
        if (name === "env" && w[0] === "-S" && w[1] !== undefined) nest(w[1], cur);
        w = w.slice(lead.includes(w[0]) ? 2 : 1);
      }
      if (name === "timeout" && w.length && /^[\d.]+[smhd]?$/.test(w[0])) w = w.slice(1);
    }
    if (!w.length) Object.assign(exported, env); // a bare `VAR=value` line sets it for what follows
    const cmd = w.length ? basename(w[0]) : "";
    if (cmd === "cd" || cmd === "pushd") {
      const arg = w.slice(1).find((x) => !x.startsWith("-") || x === "-");
      if (arg && arg !== "-") cur = resolve(cur, expand(arg));
    } else if (cmd === "export") {
      for (const x of w.slice(1)) { const a = ASSIGN.exec(x); if (a) exported[a[1]] = a[2]; }
    } else if (cmd === "eval") {
      nest(w.slice(1).join(" "), cur);
    } else if (SHELLS.has(cmd)) {
      const c = w.findIndex((x, n) => n > 0 && /^-[a-z]*c[a-z]*$/.test(x));
      if (c > 0 && w[c + 1] !== undefined) nest(w[c + 1], cur);
      else if (c < 0) {
        // A shell with no -c and no script argument reads commands from stdin: the text piped into it, its
        // here-string or its heredoc is a command line.
        const hs = w.indexOf("<<<");
        const rest = w.slice(1).filter((x, n) => !x.startsWith("-") && n + 1 !== hs && n !== hs);
        if (rest.length === 0) {
          if (seg.piped) nest(chain, cur);
          if (hs > 0) nest(w[hs + 1] ?? "", cur);
          for (const doc of seg.docs) nest(doc.body, cur);
        }
      }
    }
    if (w.length) out.push({ words: w, cwd: cur, env, lead: seg.words.slice(0, seg.words.length - w.length) });
    chain += " " + seg.words.join(" ") + seg.docs.map((d) => "\n" + d.body).join("");
    for (let k = 0; k < seg.close; k++) if (stack.length) cur = stack.pop();
  }
  return out;
}

// The directory a `git <sub>` command targets (sub: (words, k) => boolean, k at the subcommand word), or null when
// the command line runs none. Fails closed: an unquoted `git … <sub>` anywhere in a command's words counts, even
// behind a wrapper the walker does not know, at the working directory the walk has reached.
export function gitTarget(command, baseCwd, sub) {
  for (const { words: w, cwd } of shellCommands(command, baseCwd)) {
    for (let i = 0; i < w.length; i++) {
      if (basename(w[i]) !== "git") continue;
      let at = cwd, k = i + 1;
      while (k < w.length && w[k].startsWith("-")) {
        if (w[k] === "-C" && w[k + 1] !== undefined) { at = resolve(at, expand(w[k + 1])); k += 2; }
        else if (w[k] === "-c" || w[k] === "--git-dir" || w[k] === "--work-tree" || w[k] === "--namespace") k += 2;
        else k++;
      }
      if (k < w.length && sub(w, k)) return at;
    }
  }
  return null;
}

/* ---- PR merges ---- */

// The one form every refusal names: each value literal, so a gate can read which PR and which head.
export const MERGE_FORM = "`gh api -X PUT repos/<owner>/<repo>/pulls/<number>/merge -f merge_method=squash -f sha=<40-hex head>`";
const refuse = (why) => ({ refuse: `${why}. Merge with ${MERGE_FORM}, every value written out (no variables), so the gate can read which PR and head it lands` });

const NAME = /^[\w.-]+$/;
const SHA = /^[0-9a-f]{40}$/;
const slugOf = (v) => (/^(?:https:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(v || "") || []).slice(1);
const originOf = (dir) => {
  const url = spawnSync("git", ["-C", dir || ".", "remote", "get-url", "origin"], { encoding: "utf8" }).stdout || "";
  return (/github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?\s*$/.exec(url.trim()) || []).slice(1);
};

// Values of an option given as `-X v`, `--method v`, `--method=v` or `-Xv`.
function optionValues(w, short, ...long) {
  const out = [];
  for (let i = 0; i < w.length; i++) {
    if (w[i] === short || long.includes(w[i])) { out.push(w[i + 1] ?? ""); i++; }
    else if (long.some((l) => w[i].startsWith(`${l}=`))) out.push(w[i].slice(w[i].indexOf("=") + 1));
    else if (w[i].startsWith(short) && !w[i].startsWith("--") && w[i].length > short.length) out.push(w[i].slice(short.length));
  }
  return out;
}

// The one literal 40-hex head a command pins (a `sha=<sha>` field, or `sha` in a JSON body word, read as GitHub
// would parse it), else undefined: two different heads, a body from a file, or JSON that does not parse pin nothing.
function pinnedSha(w) {
  if (w.includes("--input") || w.some((x) => x.startsWith("--input="))) return undefined; // gh sends the file, not the fields
  const found = new Set();
  const FIELD_FLAG = /^(?:-[fFd]|--(?:raw-)?field|--data(?:-raw|-binary)?)$/;
  for (const [i, x] of w.entries()) {
    // A field glued to its flag (`-fsha=…`, `--field=sha=…`), or a bare `sha=…` word right after a field flag; `-H sha=…` sends no sha.
    const field = /^(?:-[fFd]|--(?:raw-)?field=|--data(?:-raw|-binary)?=)sha=(.*)$/s.exec(x) || (FIELD_FLAG.test(w[i - 1] || "") && /^sha=(.*)$/s.exec(x));
    if (field) found.add(field[1]);
    else if (x.startsWith("@")) found.add("@file");
    else if (x.includes('"sha"')) { try { found.add(String(JSON.parse(x).sha)); } catch { found.add("unparsed"); } }
  }
  const [only] = found;
  return found.size === 1 && SHA.test(only) ? only : undefined;
}

const MERGE_PATH = /(?:^|\/)pulls\/[^/]*\/(?:merge|ccr\/auto_merge)\/?(?:\?.*)?$/;
const MERGE_PATH_READ = /^(?:https:\/\/api\.github\.com)?\/?repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)\/(?:merge|ccr\/auto_merge)\/?$/;
const READ_METHODS = new Set(["GET", "HEAD", "POST", "PATCH", "DELETE"]); // none of these merges at a pulls merge path
const GH_API_VALUE_FLAGS = new Set(["-X", "--method", "-f", "--raw-field", "-F", "--field", "-H", "--header", "--input", "-q", "--jq", "-t", "--template", "--hostname", "--cache", "-p", "--preview"]);
const CURL_VALUE_FLAGS = new Set(["-X", "--request", "-H", "--header", "-d", "--data", "--data-raw", "--data-binary", "--data-urlencode", "--json", "-T", "--upload-file", "-o", "--output", "-u", "--user", "-A", "--user-agent", "-e", "--referer", "-b", "--cookie", "-c", "--cookie-jar", "-F", "--form", "--form-string", "-w", "--write-out", "-m", "--max-time", "--connect-timeout", "--retry", "--retry-delay", "--cacert", "--cert", "--key", "-K", "--config", "-x", "--proxy", "--oauth2-bearer", "--url", "--resolve", "--connect-to", "-E", "-r", "--range", "--limit-rate", "-C", "--continue-at", "-z", "--time-cond", "-U", "--proxy-user", "--interface", "--unix-socket", "--aws-sigv4"]);
const GH_VALUE_FLAGS = new Set(["-R", "--repo", "--match-head-commit", "-b", "--body", "-F", "--body-file", "-t", "--subject", "-A", "--author-email"]);

// The merge one simple command makes: a target, `{ refuse }` when it is merge-shaped but unreadable, or null.
/* curl lets short flags share one dash and glue a value on (`-sXPUT`, `-sT file`, `-Tfile`): written apart, one flag per
   word, so every later read sees `-X PUT` and `-T file` whatever the spelling. A value-taking flag ends its bundle. */
const CURL_SHORT_VALUED = new Set([...CURL_VALUE_FLAGS].filter((f) => /^-[A-Za-z]$/.test(f)).map((f) => f[1]));
function unbundle(words) {
  const out = [];
  for (const x of words) {
    if (!/^-[A-Za-z0-9]./.test(x)) { out.push(x); continue; }
    for (let i = 1; i < x.length; i++) {
      out.push(`-${x[i]}`);
      if (CURL_SHORT_VALUED.has(x[i])) { if (i + 1 < x.length) out.push(x.slice(i + 1)); break; }
    }
  }
  return out;
}

function mergeOf({ words, cwd, env }, processEnv) {
  let w = words;
  // The repo gh would use when the command names none: GH_REPO, else the working directory's origin. A GH_REPO the
  // walker cannot read is no repo (never swapped for the origin).
  const repoHere = () => {
    const named = env.GH_REPO ?? processEnv.GH_REPO;
    return named ? slugOf(named) : originOf(cwd);
  };
  const noRepo = () => refuse("The repository this merge targets cannot be told from the command; name it written out (`gh pr merge <number> -R <owner>/<repo>`)");

  // GraphQL names a PR by node id: never readable as owner/repo#number.
  if (w.some((x) => x === "graphql" || /^https?:\/\/\S+\/graphql$/.test(x))) {
    if (w.some((x) => /mergePullRequest|enablePullRequestAutoMerge/.test(x))) return refuse("A graphql merge mutation names the PR by node id, which no gate can tie to a reviewed PR number and head");
    if (w.includes("--input") || w.some((x) => /^(?:query=|--input=)?@/.test(x) || x.startsWith("--input="))) return refuse("A graphql call whose body is read from a file or stdin cannot be read by the gate: inline the query");
  }

  // REST: PUT to a pulls merge path, by any client (gh api, curl, anything else that takes the path and method as words).
  const client = basename(w[0]);
  if (client === "curl") w = unbundle(w);
  const path = w.find((x) => MERGE_PATH.test(x));
  const methods = [...optionValues(w, "-X", "--method", "--request"), ...w.filter((x) => /^put$/i.test(x)), ...(client === "curl" && w.some((x) => /^-T/.test(x) || x.startsWith("--upload-file")) ? ["PUT"] : [])].map((m) => m.toUpperCase());
  // A PUT whose endpoint holds a variable or a substitution could be a merge the gate cannot read. The endpoint is
  // found by position (the words that are neither a flag nor a flag's value), so a variable in a field or a body file is not it.
  if (!path && methods.includes("PUT") && (client === "curl" || (client === "gh" && w[1] === "api"))) {
    const valued = client === "gh" ? GH_API_VALUE_FLAGS : CURL_VALUE_FLAGS;
    const rest = w.slice(client === "gh" ? 2 : 1);
    const endpoints = rest.filter((x, i) => (!x.startsWith("-") && !valued.has(rest[i - 1])) || x.startsWith("--url="));
    if (rest.includes("--url")) endpoints.push(rest[rest.indexOf("--url") + 1] || "");
    if ((client === "gh" ? endpoints.slice(0, 1) : endpoints).some((x) => /[$`]/.test(x)))
      return refuse("This PUT names its path with a variable or a substitution, so the gate cannot tell whether it merges a pull request: write the path out");
  }
  if (path && methods.some((m) => !READ_METHODS.has(m))) {
    const m = MERGE_PATH_READ.exec(path);
    if (!m || methods.some((x) => x !== "PUT")) return refuse("This is a pull-request merge call whose method, repository or PR number is not written out");
    let [, owner, repo] = m;
    if (owner === "{owner}" || repo === "{repo}") {
      const [o, r] = repoHere();
      if (!o) return noRepo();
      if (owner === "{owner}") owner = o;
      if (repo === "{repo}") repo = r;
    }
    if (!NAME.test(owner) || !NAME.test(repo)) return refuse("This is a pull-request merge call whose repository is not written out");
    const sha = pinnedSha(w);
    return { owner, repo, pullNumber: Number(m[3]), ...(sha ? { expectedHeadSha: sha } : {}), via: basename(w[0]) === "gh" ? "gh api" : basename(w[0]) };
  }

  // A command whose name is a variable, followed by `pr merge`: gh behind a name the walker cannot read.
  if (w[0].includes("$") && w.some((x, i) => x === "pr" && w[i + 1] === "merge")) return refuse("This is a `pr merge` whose command name is not written out");

  // `gh pr merge <number|URL>`: refused by the cloud platform, still read (the Mac runs it).
  const g = w.findIndex((x) => basename(x) === "gh");
  if (g >= 0) {
    const flags = {}, args = [];
    for (let i = g + 1; i < w.length; i++) {
      const x = w[i];
      if (!x.startsWith("-")) args.push(x);
      else if (x.includes("=")) flags[x.slice(0, x.indexOf("="))] = x.slice(x.indexOf("=") + 1);
      else if (GH_VALUE_FLAGS.has(x)) flags[x] = w[++i] ?? "";
      else flags[x] = true;
    }
    if (args[0] === "pr" && args[1] === "merge" && !flags["--disable-auto"] && !flags["--help"] && !flags["-h"]) {
      const named = args.slice(2);
      const url = named.length === 1 ? /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)\/?$/.exec(named[0]) : null;
      const number = named.length === 1 ? /^#?(\d+)$/.exec(named[0]) : null;
      if (!url && !number) return refuse("`gh pr merge` must name the PR number (`gh pr merge <number> -R <owner>/<repo>`): a branch name or no argument merges whichever PR the branch has");
      const flag = flags["-R"] ?? flags["--repo"];
      const [owner, repo] = url ? [url[1], url[2]] : flag !== undefined ? slugOf(String(flag)) : repoHere();
      if (!owner) return noRepo();
      const sha = flags["--match-head-commit"];
      return { owner, repo, pullNumber: Number((url || number).at(-1)), ...(SHA.test(sha || "") ? { expectedHeadSha: sha } : {}), via: "gh pr merge" };
    }
  }

  // `node …/merge-after-review.mjs --pr <owner>/<repo>#<number>`: the script reads the verdict itself; the gate reads it too.
  const script = w.findIndex((x) => basename(x) === "merge-after-review.mjs");
  if (script >= 0 && (script === 0 || w.slice(0, script).some((x) => ["node", "nodejs", "bun", "deno"].includes(basename(x)))) && !w.includes("--dry-run") && w.some((x) => x === "--pr" || x.startsWith("--pr="))) {
    const m = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(optionValues(w, "--pr", "--pr").at(-1) || "");
    if (!m) return refuse("merge-after-review.mjs must be given `--pr <owner>/<repo>#<number>` written out");
    return { owner: m[1], repo: m[2], pullNumber: Number(m[3]), via: "merge-after-review" };
  }
  return null;
}

// Every PR merge a Bash command line would run, in order: `{ owner, repo, pullNumber, expectedHeadSha?, via }` for
// one a gate can check, `{ refuse: reason }` for a merge-shaped command whose PR cannot be told (the reason names
// the form to use). `expectedHeadSha` is set only for one literal 40-hex head. An empty list is a line that merges nothing.
export function mergeTargets(command, cwd, processEnv = process.env) {
  return shellCommands(command, cwd).map((c) => mergeOf(c, processEnv)).filter(Boolean);
}
