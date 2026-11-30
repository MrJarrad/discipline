#!/usr/bin/env node
/* PreToolUse (Agent|Task|Bash) — reads every dispatch before it launches. It
   REFUSES only where the outcome is wrong and cannot be repaired from the call
   itself; every form check FIXES the call (`updatedInput`, a full replacement
   of the tool input, docs: code.claude.com/docs/en/hooks § PreToolUse) or
   WARNS (`additionalContext`) and lets it run. DISC-351 step 5 (audit finding
   4, 2026-11-23): "Form checks become warnings or auto-fixes." Probed on
   claude 2.1.330: a rewritten Agent prompt reaches the child.

   REFUSALS (outcome checks), first failure reported:
   1. MODEL SET EXPLICITLY — an unset `model` inherits the parent's
      (model-routing).
   2. LOCAL NAMES ITS NEED — a `local —` dispatch with no `Local because:
      (a|b|c)` line runs on the wrong surface (routing HARD-RULES 9, DISC-232).
      9. LOCAL NAMES ITS NEED is the historical number of this law.
   3. RESOLVE RESULT — a brief that adds or renames a Figma variable carries
      `## Resolve result` (DISC-347).
   Bash: kill-by-name, force-push and an unrunnable Mac job are refused too.

   FIXES (the call runs with the repaired input; the parent is told what changed):
   - DESCRIPTION LABEL — rebuilt as `cloud|local — job (model): task`: a
     hyphen or en dash becomes the em dash, a missing surface becomes `cloud`,
     the job comes from `subagent_type` when absent, and the parenthesised
     model is always the `model` actually set. A label with no task, or an
     unknown surface word, is left as written with a warning.
   - BASH AGENT LABEL — the same rebuild when the description names a model;
     otherwise a warning.
   - TEMPLATE PLACEHOLDER — `{HOUSE}` outside code is replaced by the House
     rules block from dispatch-brief/references/HOUSE-RULES.md (DISC-170).
   - PROGRESS HEADING — a `Size: component|system` brief with no `## Progress`
     path gets one: `~/.claude/progress/<stamp>-<task>-progress.md`.

   WARNINGS (the call runs unchanged):
   - SKILLS LINE missing; SOURCE-CONTRACT LOCK ROWS (`Means technically`
     header, a backticked mechanism identifier in a quote cell, a Source cell
     outside export-silent | export-vs-ruling | operator-round); a LINE brief
     asking for a read-back.

   The prompt word cap is gone (DISC-351 step 5: "Remove the word cap");
   dispatch-brief's length target stays a writing target.

   EXEMPT: `subagent_type` Explore and Plan — the parent's own reconnaissance.

   The checks are exported as pure functions so the tests drive them directly;
   the CLI wrapper only does stdin/stdout. */
import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname, basename, resolve } from "node:path";
import { macJobProblems } from "../scripts/mac-job-check.mjs";
import { loadavg, cpus } from "node:os";
import { upsertLane, expandHome, withRegistryLock, loadRegistry } from "./progress-registry.mjs";

// Parent reconnaissance, not a job dispatch — see the EXEMPT note above.
// The brief's own `Job:` line (build, design, research, review, release, plan) names the work; it wins over the agent type.
export const jobFromBrief = (prompt = "") => /^\s*\**Job:\**\s*(build|design|research|review|release|plan)\b/im.exec(String(prompt))?.[1].toLowerCase() ?? null;

export const EXEMPT_SUBAGENTS = new Set(["Explore", "Plan"]);

// `cloud — job (model): task`. Em dash, because that is what routing and
// dispatch-brief both write; a hyphen here would pass a description the law
// files do not describe.
const DESCRIPTION_SHAPE = /^(cloud|local) — ([A-Za-z][A-Za-z0-9 -]*?) \(([^()]+)\): *\S/;
const JOB = /^[A-Za-z][A-Za-z0-9 -]*$/;
// A leading surface word and its separator: em dash, en dash, `--`, or a hyphen with a space before it.
const SURFACE_SEP = /^\s*([A-Za-z]+)\s*(?:—|–|--|(?<=\s)-)\s*/;

/* Rebuilds a dispatch label as `surface — job (model): task`. Returns { description } when it is
   already canonical, { description, fixed: true } when rebuilt, or { description, warning } (unchanged)
   when it cannot be rebuilt: an unknown surface word, no task, or no job/model to fill from.
   `job` is the fallback when the label names none (an Agent call's subagent_type; null for Bash).
   `surface` is the default when the label names none: `local` when the brief carries a `Local because:`
   line, else `cloud` (#238 review amber 1). */
export function normaliseDescription(description = "", { model = "", job = null, surface: defaultSurface = "cloud" } = {}) {
  const d = String(description).trim();
  const m0 = String(model || "").trim();
  const shape = DESCRIPTION_SHAPE.exec(d);
  if (shape && (!m0 || shape[3].trim() === m0)) return { description: d };
  let surface = defaultSurface;
  let rest = d;
  const sep = SURFACE_SEP.exec(d);
  const bare = /^(cloud|local)\s+(?=\S)/i.exec(d); // `cloud engineer: x` — the surface with no separator (amber 2)
  if (sep) {
    const word = sep[1].toLowerCase();
    if (word !== "cloud" && word !== "local") return { description: d, warning: `unknown surface "${sep[1]}"; expected cloud or local` };
    surface = word;
    rest = d.slice(sep[0].length);
  } else if (bare) {
    surface = bare[1].toLowerCase();
    rest = d.slice(bare[0].length);
  }
  const parts = /^([^():]*?)\s*(?:\(([^()]*)\))?\s*:\s*([\s\S]*)$/.exec(rest);
  const named = parts ? parts[1].trim() : "";
  const labelModel = parts?.[2]?.trim() || "";
  const task = (parts ? parts[3] : rest).trim();
  const who = named || job || "";
  const useModel = m0 || labelModel;
  if (!task || !JOB.test(who) || !useModel) {
    return { description: d, warning: "cannot rebuild `surface — job (model): task` — " + (!task ? "no task" : !useModel ? "no model" : "no job") };
  }
  const fixed = `${surface} — ${who} (${useModel}): ${task}`;
  return fixed === d ? { description: d } : { description: fixed, fixed: true };
}

// DISC-232: a local dispatch names one of routing HARD-RULES 9's three local needs, (a) deployed
// surface, (b) machine-bound stack, (c) this machine's state, followed by its words.
export const LOCAL_BECAUSE = /^\s*\**Local because\**:\s*\(([abc])\)\s*\S/im;

/* Does this Bash command launch an agent? `claude` with `-p`/`--print`/`--cloud`,
   `workflow.mjs`, the Mac-queue runner, or a write of a Mac-queue job file — each
   at the start of a shell segment. Heredoc bodies and quoted spans are removed
   first (`stripNonCode`), so a commit message, a README heredoc or a `grep "…"`
   that merely mentions a launch never counts (reviewer R1, 1.102.0). */
export function stripNonCode(command = "") {
  let text = String(command);
  // Heredoc bodies: everything from the line after `<<[-]'TAG'` up to the TAG line.
  text = text.replace(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1[^\n]*\n[\s\S]*?(?:\n\s*\2(?=\n|$)|$)/g, (m) => m.slice(0, m.indexOf("\n")));
  // Quoted spans (newlines inside them are not segment boundaries).
  return text.replace(/'[^']*'|"(?:\\[\s\S]|[^"\\])*"/g, '""');
}
const SEGMENT_START = String.raw`(?:^|[;&|(\n])\s*(?:[A-Za-z_]\w*=\S*\s+)*`;
const AGENT_LAUNCHES = [
  new RegExp(SEGMENT_START + String.raw`(?:\S*/)?claude\s(?:[^;&|\n]*\s)?(?:-p|--print|--cloud)(?=\s|$)`),
  new RegExp(SEGMENT_START + String.raw`(?:node\s+)?\S*workflow\.mjs(?=\s|$)`),
  new RegExp(SEGMENT_START + String.raw`(?:(?:ba)?sh\s+)?\S*mac-queue/run\.sh(?=\s|$)`),
  new RegExp(SEGMENT_START + String.raw`git\s+add\b[^;&|\n]*queue/mac/pending/`),
  /\s>>?\s*\S*queue\/mac\/pending\//,
  /(?:^|[;&|(\n])\s*tee\s+(?:-a\s+)?\S*queue\/mac\/pending\/|\|\s*tee\s+(?:-a\s+)?\S*queue\/mac\/pending\//,
];
export function launchesAgent(command = "") {
  const text = stripNonCode(command);
  return AGENT_LAUNCHES.some((re) => re.test(text));
}

/* Commands that run another command: `sudo`, `env VAR=1`, `timeout 5`, `command`, `nice -n 5`… Each may
   carry flags, `VAR=value` words, a duration or a signal name before the command it runs. `command -v`
   is a lookup, not a run, so `command` takes no flag. */
const WRAPPERS = String.raw`(?:(?:sudo|env|xargs|nohup|exec|time|timeout|nice|ionice|stdbuf|setsid)\s+(?:(?:-\S+|[A-Za-z_]\w*=\S*|\d+[smhd]?|[A-Z]{2,})\s+)*|command\s+(?!-))*`;
const SHELL_C = new RegExp(
  SEGMENT_START + WRAPPERS + String.raw`(?:\S*/)?(?:ba|z|da|k)?sh\s+(?:-\S+\s+)*?-\w*c\w*\s+(?:'([^']*)'|"((?:\\[\s\S]|[^"\\])*)")`,
  "g",
);
function stripHeredocs(text) {
  return String(text).replace(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1[^\n]*\n[\s\S]*?(?:\n\s*\2(?=\n|$)|$)/g, (m) => m.slice(0, m.indexOf("\n")));
}

/* The texts a command can run: its own code, plus the body of each `sh|bash|zsh -c '…'` in it (to depth 3),
   so a wrapped `bash -c 'pkill x'` is read as `pkill x`. `unquoted` keeps quoted words instead of blanking
   them, for checks that read arguments (`git push origin "+x"`). */
function scanTexts(command, { unquoted = false } = {}) {
  const out = [];
  const queue = [[String(command), 0]];
  while (queue.length) {
    const [raw, depth] = queue.pop();
    const code = stripHeredocs(raw);
    out.push(unquoted ? code.replace(/['"]/g, "") : stripNonCode(raw));
    if (depth >= 3) continue;
    for (const m of code.matchAll(SHELL_C)) queue.push([m[1] ?? m[2], depth + 1]);
  }
  return out;
}

/* A small shell reader for the checks that need to know which command is being run, with which words and
   in which directory (kill-by-name, force-push, Mac-job add). It splits at every place a new command can
   start — `; & | newline ( ) { } $( ` backtick` — outside quotes, drops `if/then/do/!` and wrapper words
   (`sudo`, `env X=1`, `timeout 5`, `command`…), reads `cd`, and recurses into the body of `sh|bash|zsh -c`,
   `eval` and `<<<` so a wrapped command is read as itself. A command built by an expansion (`$G push -f`, `git push $FORCE`) cannot be read here. The Mac-job check treats `$` in an add path as unknown and asks git; push and kill cannot, because `git push origin "$BRANCH"` is everyday, so that is a known gap, not a conservative default. Also unread: `echo '…' | bash`, `ssh host '…'`. Regex-only matching missed `(git push -f)`, `$(…)`, `then`, `eval` (reviewer A3). */
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh"]);
const KEYWORDS = new Set(["if", "then", "else", "elif", "do", "while", "until", "!", "time", "exec", "builtin"]);
const WRAPPER_WORDS = new Set(["sudo", "doas", "env", "xargs", "nohup", "timeout", "nice", "ionice", "stdbuf", "setsid", "command"]);
// Options of a wrapper that take the next word as their value; that word is not the command (`sudo -u bob git …`).
const VALUED = {
  sudo: ["-u", "-g", "-C", "-D", "-h", "-p", "-r", "-t", "-U", "-R", "-T", "--user", "--group", "--chdir", "--host", "--prompt", "--role", "--type", "--other-user", "--chroot"],
  doas: ["-u", "-C"],
  env: ["-u", "-C", "--unset", "--chdir"],
  nice: ["-n", "--adjustment"],
  timeout: ["-s", "-k", "--signal", "--kill-after"],
  stdbuf: ["-i", "-o", "-e", "--input", "--output", "--error"],
  ionice: ["-c", "-n", "-p", "-P", "-u", "--class", "--classdata"],
  xargs: ["-I", "-n", "-L", "-P", "-s", "-d", "-a", "-E", "-l", "--max-args", "--max-lines", "--max-procs", "--delimiter"],
};

function splitSegments(code) {
  const segs = [];
  let cur = "";
  let q = null;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (q) {
      cur += c;
      if (c === "\\" && q === '"') cur += code[++i] ?? "";
      else if (c === q) q = null;
    } else if (c === "'" || c === '"') {
      q = c;
      cur += c;
    } else if (c === "\\") {
      cur += c + (code[++i] ?? "");
    } else if (c === "`") {
      segs.push(cur.trim() ? cur + " `" : cur); // a trailing word "`" marks a substitution inside an add
      cur = "";
    } else if (";&|\n(){}".includes(c)) {
      segs.push(cur);
      cur = "";
    } else cur += c;
  }
  segs.push(cur);
  return segs;
}
function shellWords(seg) {
  const out = [];
  let cur = "";
  let has = false;
  let q = null;
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (q) {
      if (c === "\\" && q === '"') { cur += seg[++i] ?? ""; }
      else if (c === q) q = null;
      else cur += c;
    } else if (c === "'" || c === '"') { q = c; has = true; }
    else if (c === "\\") { cur += seg[++i] ?? ""; has = true; }
    else if (/\s/.test(c)) { if (has || cur) out.push(cur); cur = ""; has = false; }
    else { cur += c; has = true; }
  }
  if (has || cur) out.push(cur);
  return out;
}

// `$(…)` and `` `…` `` inside a double-quoted span still run; the segment splitter keeps quoted spans whole, so read them here.
function dquoteSubstitutions(seg) {
  const bodies = [];
  let q = null;
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (q === "'") { if (c === "'") q = null; continue; }
    if (c === "\\") { i++; continue; }
    if (q === '"') {
      if (c === '"') q = null;
      else if (c === "$" && seg[i + 1] === "(") {
        let depth = 1;
        let j = i + 2;
        for (; j < seg.length && depth; j++) depth += seg[j] === "(" ? 1 : seg[j] === ")" ? -1 : 0;
        bodies.push(seg.slice(i + 2, j - 1));
        i = j - 1;
      } else if (c === "`") {
        const j = seg.indexOf("`", i + 1);
        if (j > 0) { bodies.push(seg.slice(i + 1, j)); i = j; }
      }
    } else if (c === "'" || c === '"') q = c;
  }
  return bodies;
}
// Heredocs with the line that opens each: a body fed to a shell or `eval` is code.
const HEREDOC_BODY = /<<-?\s*(['"]?)([A-Za-z_]\w*)\1[^\n]*\n([\s\S]*?)(?:\n\s*\2(?=\n|$)|$)/g;
function heredocs(text) {
  return [...String(text).matchAll(HEREDOC_BODY)].map((m) => ({
    opener: text.slice(text.lastIndexOf("\n", m.index) + 1, m.index + m[0].indexOf("\n")).replace(/<<-?\s*(['"]?)\w+\1/, ""),
    body: m[3],
  }));
}

/* Every simple command in `command`: { name, args, dir } (name is the basename, wrappers removed; dir is the
   working directory the earlier `cd`s and `git -C` set). Bodies of `-c`/eval/here-strings are included. */
export function simpleCommands(command, cwd = process.cwd(), depth = 0) {
  const found = [];
  let dir = cwd;
  if (depth < 4)
    for (const h of heredocs(command))
      if (simpleCommands(h.opener, cwd, depth + 1).some((c) => c.bareShell)) found.push(...simpleCommands(h.body, cwd, depth + 1));
  for (const seg of splitSegments(stripHeredocs(command))) {
    if (depth < 4) for (const body of dquoteSubstitutions(seg)) found.push(...simpleCommands(body, dir, depth + 1));
    let w = shellWords(seg);
    for (let guard = 0; w.length && guard < 40; guard++) {
      if (/^[A-Za-z_]\w*=/.test(w[0]) || KEYWORDS.has(w[0])) w = w.slice(1);
      else if (WRAPPER_WORDS.has(w[0])) {
        if (w[0] === "command" && /^-[vV]/.test(w[1] ?? "")) { w = []; break; } // a lookup, not a run
        const wrapper = w[0];
        w = w.slice(1);
        while (w.length && /^(?:-\S*|[A-Za-z_]\w*=\S*|\d+[smhd]?|[A-Z]{2,})$/.test(w[0])) w = w.slice(VALUED[wrapper]?.includes(w[0]) ? 2 : 1);
      } else break;
    }
    if (!w.length) continue;
    const name = w[0].replace(/^.*\//, "");
    const args = w.slice(1);
    if (name === "cd") { if (args.find((a) => !a.startsWith("-"))) dir = resolve(dir, expandHome(args.find((a) => !a.startsWith("-")))); continue; }
    if (depth < 4) {
      if (name === "eval") {
        if (!args.length) found.push({ name, args, dir, bareShell: true });
        else found.push(...simpleCommands(args.join(" "), dir, depth + 1));
        continue;
      }
      if (SHELLS.has(name)) {
        const c = args.findIndex((a) => /^-[a-z]*c[a-z]*$/.test(a));
        const here = args.indexOf("<<<");
        const body = c >= 0 ? args[c + 1] : here >= 0 ? args[here + 1] : undefined;
        if (body !== undefined) found.push(...simpleCommands(body, dir, depth + 1));
        else if (!args.some((a) => !a.startsWith("-") && !/^\d*[<>]/.test(a)) || args.includes("-s") || args.includes("-")) found.push({ name, args, dir, bareShell: true }); // reads stdin
        continue;
      }
    }
    found.push({ name, args, dir });
  }
  return found;
}

/* Is `pkill`/`killall` the command being run (at the start of a shell segment, optionally behind a wrapper
   or a path, or inside `bash -c`)? Quoted spans and heredoc bodies are stripped first, so `grep pkill`,
   `echo "pkill x"` and a commit message that mentions it pass. */
const KILL_BY_NAME = new RegExp(SEGMENT_START + WRAPPERS + String.raw`(?:\S*/)?(?:pkill|killall)(?=\s|$)`);
export function killsByName(command = "") {
  return scanTexts(command).some((t) => KILL_BY_NAME.test(t)) || simpleCommands(command).some((c) => c.name === "pkill" || c.name === "killall");
}
export function checkBashKillByName(toolInput = {}) {
  if (!killsByName(toolInput.command)) return { ok: true };
  return {
    ok: false,
    item: "kill-by-name",
    reason:
      "Bash blocked — kill-by-name: `pkill`/`killall` match processes by name and can kill another session's " +
      "browser, server or suite on a shared machine. Record the pids you start and `kill <pid>` only those " +
      "(`doer-rules.md` § Repo and safety, `agent-ops` hardening lesson 2026-10-01).",
  };
}

/* Is `git push` run with a force spelling (DISC-107, DISC-135)? `-f`/`-uf`, `--force`, `--force-with-lease`,
   `--force-if-includes`, `--mirror`, or a `+ref` refspec (`+x`, `HEAD:+x`) — behind a wrapper, `git -C dir`,
   `cd x &&` or `bash -c`. A lease is still a force: the rule is never force-push, so there is no allow form. */
/* The subcommand of a `git …` simple command and the directory it runs in (`-C dir`, `-c k=v`, `--git-dir=…` skipped). */
function gitCommand(cmd) {
  let dir = cmd.dir;
  let i = 0;
  while (i < cmd.args.length && cmd.args[i].startsWith("-")) {
    const a = cmd.args[i];
    if (a === "-C" && cmd.args[i + 1]) { dir = resolve(dir, expandHome(cmd.args[i + 1])); i += 2; }
    else if (["-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"].includes(a)) i += 2;
    else i++;
  }
  return { sub: cmd.args[i], args: cmd.args.slice(i + 1), dir };
}
// git takes any unique prefix of a long option: `--force-w`, `--mir` (3+ characters after `--`).
const FORCE_LONG = ["force", "force-with-lease", "force-if-includes", "mirror"];
const isForceFlag = (a) =>
  /^-[A-Za-z]*f[A-Za-z]*$/.test(a) || (a.startsWith("--") && a.length >= 5 && FORCE_LONG.some((n) => n.startsWith(a.slice(2).split("=")[0])));
export function forcePushes(command = "") {
  return simpleCommands(command).some((c) => {
    if (c.name !== "git") return false;
    const g = gitCommand(c);
    return g.sub === "push" && g.args.some((a) => isForceFlag(a) || /^\+|:\+/.test(a));
  });
}
export function checkBashForcePush(toolInput = {}) {
  if (!forcePushes(toolInput.command)) return { ok: true };
  return {
    ok: false,
    item: "force-push",
    reason:
      "Bash blocked — force-push: `git push` with `-f`, `--force`, `--force-with-lease`, `--mirror` or a `+ref` " +
      "refspec can overwrite history on the remote. Push the branch normally; if the remote moved, fetch and " +
      "merge (or ask the operator) — never force (`doer-rules.md` § Repo and safety, DISC-107).",
  };
}

/* `git add queue/mac/pending/…` files a Mac job, so mac-job-check runs on each file being added first
   (DISC-144; the runner refuses a bad job only after it is claimed). Fails closed: a file the gate cannot
   read, or a path it cannot resolve, is refused with the problem named. `cd x &&` and `git -C x` move the
   directory the path resolves against. */
const PENDING = /queue\/mac\/pending(?:\/|$)/;
function pendingFiles(arg, cwd) {
  const target = resolve(cwd, expandHome(arg));
  if (/[*?[]/.test(basename(target))) {
    const re = new RegExp("^" + basename(target).replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$");
    return readdirSync(dirname(target)).filter((f) => re.test(f)).map((f) => join(dirname(target), f));
  }
  if (statSync(target).isDirectory()) return readdirSync(target).filter((f) => f.endsWith(".md")).map((f) => join(target, f));
  return [target];
}
/* Does this `git add` pathspec cover queue/mac/pending without naming it — `.`, `:/`, a glob, or `queue`,
   `queue/mac` (an ancestor of the pending directory in the repo `dir` belongs to)? */
function coversPending(arg, dir) {
  if (arg.startsWith(":") || /[*?[]/.test(arg)) return true;
  let top;
  try { top = repoTop(dir); } catch { return true; } // no repo to say: treat as covering, so the add fails closed
  const pending = join(top, "queue", "mac", "pending");
  const target = resolve(dir, expandHome(arg));
  return pending === target || pending.startsWith(target.replace(/\/+$/, "") + "/");
}
function repoTop(dir) {
  return execFileSync("git", ["-C", dir, "rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}
// The pending jobs a tree-wide add would stage, from `git status`; a failure to ask is a problem (fails closed).
function stagedPendingProblems(dir, trackedOnly) {
  try {
    const top = repoTop(dir);
    const out = execFileSync("git", ["-C", top, "status", "--porcelain", "-z", "--untracked-files=all", "--", "queue/mac/pending"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const found = [];
    const entries = out.split("\0").filter(Boolean);
    for (let n = 0; n < entries.length; n++) {
      const [xy, file] = [entries[n].slice(0, 2), entries[n].slice(3)];
      if (xy[0] === "R" || xy[0] === "C") n++; // a rename carries its old path as the next entry
      if (!file.endsWith(".md") || xy.includes("D") || (trackedOnly && xy === "??")) continue;
      for (const p of macJobProblems(readFileSync(join(top, file), "utf8"))) found.push(`${join(top, file)}: ${p}`);
    }
    return found;
  } catch (err) {
    return [`this add stages the whole tree and git could not say whether queue/mac/pending files are in it (${err.code ?? err.message})`];
  }
}
export function checkBashMacJob(toolInput = {}, startCwd = process.cwd()) {
  const problems = [];
  for (const cmd of simpleCommands(toolInput.command ?? "", startCwd)) {
    if (cmd.name !== "git") continue;
    const { sub, args, dir } = gitCommand(cmd);
    if (sub !== "add" && sub !== "stage") continue;
    const flags = args.filter((a) => a.startsWith("-") && a !== "--");
    const paths = args.filter((a) => !a.startsWith("-") && a !== "--");
    let unknown = false; // a pathspec the gate cannot read ahead of time: ask git what is staged
    const pf = args.findIndex((a) => a.startsWith("--pathspec-from-file"));
    if (pf >= 0) {
      const [, inline] = args[pf].split(/=(.*)/s);
      const file = inline ?? args[pf + 1];
      try {
        if (!file || file === "-") throw new Error("stdin");
        const nul = args.includes("--pathspec-file-nul");
        paths.push(...readFileSync(resolve(dir, expandHome(file)), "utf8").split(nul ? "\0" : "\n").map((l) => l.trim()).filter(Boolean));
        if (inline === undefined) paths.splice(paths.indexOf(file), 1);
      } catch (err) {
        problems.push(`${args[pf]}: the pathspec list cannot be read ahead of the add (${err.code ?? err.message})`);
      }
    }
    for (const arg of paths) {
      if (/[$`]/.test(arg)) { unknown = true; continue; }
      if (PENDING.test(resolve(dir, expandHome(arg)) + "/")) {
        try {
          for (const file of pendingFiles(arg, dir))
            for (const p of macJobProblems(readFileSync(file, "utf8"))) problems.push(`${file}: ${p}`);
        } catch (err) {
          problems.push(`${arg}: cannot be read to check (${err.code ?? err.message})`);
        }
      }
    }
    // `git add -A`, `.`, `-u`, `queue`, a substitution … stage pending jobs without naming them: ask git.
    const treeWide = !paths.length && flags.some((f) => /^(?:--all|--update|-[a-zA-Z]*[Au][a-zA-Z]*)$/.test(f));
    if (unknown || treeWide || paths.some((w) => !PENDING.test(resolve(dir, expandHome(w)) + "/") && coversPending(w, dir)))
      problems.push(...stagedPendingProblems(dir, flags.some((f) => /^(?:--update|-[a-zA-Z]*u[a-zA-Z]*)$/.test(f)) && !flags.some((f) => /^(?:--all|-[a-zA-Z]*A[a-zA-Z]*)$/.test(f))));
  }
  if (!problems.length) return { ok: true };
  return {
    ok: false,
    item: "mac-job-check",
    reason:
      `Bash blocked — mac-job-check: this adds a Mac job the runner would refuse or kill. ${problems.join("; ")}. ` +
      "Fix the job file (hooks/scripts/mac-job-check.mjs <file> lists the same problems) and add it again (DISC-144).",
  };
}

/* Bash that launches an agent carries `local — job (model): task` (or
   `cloud —`) in its `description`, the one regex Agent dispatches use. */
export function checkBashAgentLabel(toolInput = {}) {
  const { command = "", description = "" } = toolInput;
  if (!launchesAgent(command) || DESCRIPTION_SHAPE.test(description)) return { ok: true };
  // Form, not outcome: rebuild the label when it names a model, else warn (DISC-351 step 5).
  const label = normaliseDescription(description);
  if (label.fixed) {
    return {
      ok: true,
      input: { ...toolInput, description: label.description },
      notes: [{ kind: "fixed", item: "bash-description", text: `description ${JSON.stringify(description)} → ${JSON.stringify(label.description)}` }],
    };
  }
  return {
    ok: true,
    notes: [{
      kind: "warning",
      item: "bash-description",
      text:
        `this command launches an agent; its \`description\` should read \`cloud|local — job (model): task\`, got ${JSON.stringify(description)} (${label.warning}). ` +
        `The background-task list shows it; it is how the operator sees which agent is running (\`dispatch-brief\` § Job + model).`,
    }],
  };
}

// The three legal Source cells for a Source-contract lock row (Change 1).
export const SOURCE_CONTRACT_CELLS = new Set(["export-silent", "export-vs-ruling", "operator-round"]);

// A backticked mechanism identifier — only the parent could have authored
// this inside a quote cell that is supposed to carry the operator's words
// verbatim: a custom property, a function call, an easing curve/token, or a
// file path with a code-file extension.
const MECHANISM_IDENTIFIER = new RegExp(
  "`(" +
    "--[\\w-]+" + // custom property
    "|[\\w-]+\\(\\)" + // function call
    "|cubic-bezier\\([^)]*\\)" + // easing curve literal
    "|ease-(?:in|out|in-out)[\\w-]*" + // easing token
    "|[\\w./-]+\\.(?:mjs|js|ts|tsx|css|md|json)" + // file path
    ")`",
  "i",
);

/* The fixed House rules block, read from dispatch-brief/references/HOUSE-RULES.md (the block's one
   source): the body of its ```markdown fence, or null when the file cannot be read. */
export function houseRulesBlock() {
  try {
    const t = readFileSync(new URL("../../skills/dispatch-brief/references/HOUSE-RULES.md", import.meta.url), "utf8");
    const start = t.indexOf("```markdown\n");
    if (start === -1) return null;
    const end = t.indexOf("\n```", start + 12);
    return end === -1 ? null : t.slice(start + 12, end);
  } catch {
    return null;
  }
}

// Split a `## Locked decisions` markdown table into its raw pipe-lines
// (header, separator, then data rows), or [] if there is no lock table.
function lockedDecisionsLines(prompt) {
  const lockIdx = prompt.search(/##\s*Locked decisions/i);
  if (lockIdx === -1) return [];
  const rest = prompt.slice(lockIdx);
  const nextHeading = rest.slice(1).search(/\n##\s/);
  const tableText = nextHeading === -1 ? rest : rest.slice(0, nextHeading + 1);
  return tableText.split("\n").filter((line) => /^\s*\|/.test(line));
}

function tableCells(row) {
  return row
    .split("|")
    .map((cell) => cell.trim())
    .filter((cell, i, arr) => !(i === 0 && cell === "") && !(i === arr.length - 1 && cell === ""));
}

/* Returns null when the check does not apply or passes, or
   { item, reason } on a violation — Change 1 (2026-09-22 lessons-for-1-92). */
export function checkSourceContractLockRows(prompt) {
  if (!/##\s*Source contract/i.test(prompt)) return null;
  const lines = lockedDecisionsLines(prompt);
  if (lines.length < 2) return null; // no lock table this round

  const header = lines[0];
  if (/means technically/i.test(header)) {
    return {
      item: "lock-rows",
      reason:
        `lock-rows: the Locked decisions header uses "Means technically". ` +
        `A Source-contract lock row uses a Source column instead — ` +
        `export-silent | export-vs-ruling | operator-round (dispatch-brief § Locked decisions).`,
    };
  }

  for (const row of lines.slice(2)) {
    const cells = tableCells(row);
    if (cells.length < 3) continue; // not a data row (e.g. malformed/short line)
    const quote = cells[1];
    const source = cells[cells.length - 1].replace(/`/g, "").trim();

    if (MECHANISM_IDENTIFIER.test(quote)) {
      return {
        item: "lock-rows",
        reason:
          `lock-rows: quote cell ${JSON.stringify(quote)} carries a backticked ` +
          `mechanism identifier (token/function/easing/path) — only the parent could have authored ` +
          `that; a Source-contract lock row quotes the operator's words only.`,
      };
    }

    if (!SOURCE_CONTRACT_CELLS.has(source)) {
      return {
        item: "lock-rows",
        reason:
          `lock-rows: source cell ${JSON.stringify(cells[cells.length - 1])} ` +
          `must be one of export-silent | export-vs-ruling | operator-round.`,
      };
    }
  }

  return null;
}

/* Returns null when a `Skills:` line names at least one skill, else
   { item, reason } — Change 1 additions (every job dispatch names its
   skills, not build verbs only). */
export function checkSkillsNamed(prompt) {
  const match = /skills?:\s*([^\n]+)/i.exec(prompt);
  const names = match
    ? match[1]
        .split(/[,;]/)
        .map((s) => s.trim().replace(/\.$/, ""))
        .filter((s) => /[A-Za-z0-9]/.test(s))
    : [];
  if (names.length > 0) return null;
  return {
    item: "skills",
    reason:
      `skills: no \`Skills:\` line naming at least one skill was found in the ` +
      `prompt. Every job dispatch names its skills — a brief naming none is malformed ` +
      `(\`routing\` § Job table).`,
  };
}

// A line brief instructing a read-back stop — `spend-levers` rule 1.
const LINE_SIZE = /Size:\s*line\b/i;
const READBACK_ASK = /##\s*Read-back|next:\s*parent\s*\(go\?\)/i;

/* Returns null when a `Size: line` brief carries no read-back-stop
   instruction, else { item, reason } — `spend-levers` rule 1, 2026-09-22. */
export function checkLineNoReadBack(prompt) {
  if (!LINE_SIZE.test(prompt)) return null;
  if (!READBACK_ASK.test(prompt)) return null;
  return {
    item: "line-readback",
    reason:
      `line-readback: this is a \`Size: line\` brief but it asks for a ` +
      `\`## Read-back\` return or a \`next: parent (go?)\` stop. Read-back stops are for ` +
      `component/system lanes only — a line lane never stops for one (\`doer-rules.md\` ` +
      `§ Size class, operator ruling 2026-09-22, \`spend-levers\` rule 1).`,
  };
}

// `Size: component` / `Size: system` briefs — `line` is exempt.
const ABOVE_LINE_SIZE = /Size:\s*(component|system)\b/i;
// Anchored to the true start of a line (the `m` flag makes `^` match after
// every `\n`, not just the string start) — a brief that quotes the heading
// in backticks mid-sentence (e.g. a Context bullet reading "write to
// `## Progress` every 10 min") never starts a line with `##`, so it is never
// mistaken for the real heading. `.search()` with no anchor found whichever
// mention came first in the prompt, real or quoted.
const PROGRESS_HEADING = /^##\s*Progress\b/im;

/* A real path, not prose that happens to mention a filename: either
   backticked (any leading `~/` or `/`, ending in a `.ext`), or a bare
   absolute (`/…`) or home-relative (`~/…`) path ending in `.ext`. Prose like
   "per doer-rules.md" has no leading `/` or `~/` and does not match — only a
   path is accepted, not a filename dropped mid-sentence. Captures the path
   itself (group 1 for the backticked form, group 2 for the bare form) so the
   caller can check the file name names a progress file, not just any file —
   a path to an unrelated file (e.g. a style guide) matches the shape but
   names the wrong file. */
const PROGRESS_PATH =
  /`((?:~\/|\/)[^\s`]*\.[A-Za-z0-9]+)`|(?:^|\s)((?:~\/|\/)\S*\.[A-Za-z0-9]+)/g;

/* The first path in `section` (per PROGRESS_PATH) whose own file name
   contains "progress" (case-insensitive) — `progress.md`, `agent-progress.md`,
   etc. — or null. A path to any other file, however real the path is, does
   not count. Exported so a doer-side hook can resolve the same lane's
   progress-file path from its own brief, rather than re-deriving the rule. */
export function findProgressPath(section) {
  if (!section) return null;
  const re = new RegExp(PROGRESS_PATH.source, "g");
  let match;
  while ((match = re.exec(section))) {
    const path = match[1] || match[2];
    const fileName = path.split("/").pop();
    if (/progress/i.test(fileName)) return path;
  }
  return null;
}

function hasProgressPath(section) {
  return findProgressPath(section) !== null;
}

// Slice from the `## Progress` heading up to (not including) the next `## `
// heading, or to the end of the prompt — the same walk `lockedDecisionsLines`
// uses for `## Locked decisions`. null when there is no `## Progress` heading.
// Exported for the same reuse reason as findProgressPath above.
export function progressSectionText(prompt) {
  const idx = prompt.search(PROGRESS_HEADING);
  if (idx === -1) return null;
  const rest = prompt.slice(idx);
  const nextHeading = rest.slice(1).search(/\n##\s/);
  return nextHeading === -1 ? rest : rest.slice(0, nextHeading + 1);
}

/* Returns null when a `Size: component`/`Size: system` brief carries a
   `## Progress` heading naming a progress-file path — absolute, `~/`, or
   backticked, on the heading's own line or any line before the next heading,
   with a file name containing "progress" — else { item, reason } —
   `lanes-survive-interruption`, 2026-09-25: a portfolio lane's brief omitted
   `## Progress` though the lane was above line, and nothing refused it. A
   `## Progress` heading followed only by prose (no path), or naming a real
   path to an unrelated file (e.g. a style guide pointed at for tone), is
   refused too — the check exists so a stopped session can find the progress
   file, not so the heading merely exists or names some other path. */
export function checkComponentSystemProgress(prompt) {
  if (!ABOVE_LINE_SIZE.test(prompt)) return null;
  const section = progressSectionText(prompt);
  if (section && hasProgressPath(section)) return null;
  return {
    item: "progress-path",
    reason:
      `progress-path: this is a \`Size: component\`/\`Size: system\` brief but ` +
      `carries no \`## Progress\` heading naming a progress-file path (absolute, \`~/\`, or ` +
      `backticked, ending in a file name that contains "progress", such as \`progress.md\`). ` +
      `Above-line lanes keep a progress file so a stopped session loses no state ` +
      `(\`doer-rules.md\` § You are the doer, \`lanes-survive-interruption\`, 2026-09-25).`,
  };
}

/* Returns null when no known template slot is left unfilled outside code, else { item, reason } —
   DISC-170. Allowlist, not a pattern: a grep of the plugin's own skills, agents and templates (2026-10-15)
   finds no upper-case brief slot in them (only path templates `{ARTIFACT}`, `${CLAUDE_SKILL_DIR}`), so the one
   slot the lesson names, `{HOUSE}`, is the list; add a slot here when a brief template starts using it.
   Ignored: fenced blocks (``` and ~~~), indented code blocks, inline code, `${X}`, and mustache `{{X}}`. */
export const BRIEF_TEMPLATE_SLOTS = ["HOUSE"];
const PLACEHOLDER = new RegExp(`(?<![$\\{])\\{(${BRIEF_TEMPLATE_SLOTS.join("|")})\\}(?!\\})`, "g");
export function checkUnfilledPlaceholders(prompt) {
  const prose = String(prompt || "")
    .replace(/^ *(```|~~~)[^\n]*\n[\s\S]*?(?:\n *\1[^\n]*|$)/gm, "")
    .replace(/^(?: {4}|\t)[^\n]*$/gm, "")
    .replace(/`[^`\n]*`/g, "");
  const found = [...new Set([...prose.matchAll(PLACEHOLDER)].map((m) => m[0]))];
  if (!found.length) return null;
  return {
    item: "placeholder",
    reason:
      `placeholder: the brief still carries unfilled template slot(s) ${found.join(", ")}. ` +
      `Fill each from its source (the house rules block is copied whole from dispatch-brief/references/HOUSE-RULES.md) ` +
      `before dispatching (backlog DISC-170).`,
  };
}

/* Code regions a slot inside is a quotation, not a slot: fenced blocks, indented lines, inline code. */
const CODE_REGION = /^ *(```|~~~)[^\n]*\n[\s\S]*?(?:\n *\1[^\n]*|$)|^(?: {4}|\t)[^\n]*$|`[^`\n]*`/gm;

/* Fills every known template slot outside code from its source — `{HOUSE}` from HOUSE-RULES.md
   (DISC-351 step 5: the placeholder check fixes instead of refusing). Returns { prompt, filled: [slots] },
   or { prompt, warning } unchanged when a slot's source cannot be read. */
export function fillPlaceholders(prompt = "", { house = houseRulesBlock() } = {}) {
  const text = String(prompt || "");
  if (!checkUnfilledPlaceholders(text)) return { prompt: text, filled: [] };
  if (house == null) return { prompt: text, warning: "{HOUSE} left unfilled: HOUSE-RULES.md could not be read" };
  const sources = { HOUSE: house.replace(/\s+$/, "") };
  // A slot alone on its line is replaced in place; one sharing its line with text becomes its own block (#238 amber 3).
  // The line is read in the whole brief (`base` is the segment's offset), so code on the same line counts as text.
  const fillProse = (s, base) =>
    s.replace(new RegExp(`([^\\S\\n]*)${PLACEHOLDER.source}([^\\S\\n]*)`, "g"), (m, _pre, slot, _post, at) => {
      const start = base + at;
      const end = start + m.length;
      const lineStart = text.lastIndexOf("\n", start - 1) + 1;
      const lineEnd = text.indexOf("\n", end);
      const textBefore = text.slice(lineStart, start).trim() !== "";
      const textAfter = text.slice(end, lineEnd === -1 ? text.length : lineEnd).trim() !== "";
      return (textBefore ? "\n\n" : "") + sources[slot] + (textAfter ? "\n\n" : "");
    });
  let out = "";
  let last = 0;
  for (const m of text.matchAll(CODE_REGION)) {
    out += fillProse(text.slice(last, m.index), last) + m[0];
    last = m.index + m[0].length;
  }
  out += fillProse(text.slice(last), last);
  return { prompt: out, filled: Object.keys(sources) };
}

/* The default progress path for an above-line brief that names none: machine-local and always
   writable, stamped so two lanes on the same task never share a file. */
export function defaultProgressPath(description = "", now = Date.now()) {
  const task = String(description).replace(/^[^:]*:\s*/, "") || "lane";
  const slug = task.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "") || "lane";
  const stamp = new Date(now).toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  return `~/.claude/progress/${stamp}-${slug}-progress.md`;
}

/* Gives a `Size: component|system` brief with no progress path one (DISC-351 step 5: the heading
   check fixes instead of refusing). Under an existing `## Progress` heading the path is added on the
   next line; with no heading, the section is appended. Returns { prompt, path } — path null when
   nothing was needed. */
export function fillProgressPath(prompt = "", description = "", now = Date.now()) {
  const text = String(prompt || "");
  if (!checkComponentSystemProgress(text)) return { prompt: text, path: null };
  const path = defaultProgressPath(description, now);
  const line = "`" + path + "`";
  const idx = text.search(PROGRESS_HEADING);
  if (idx === -1) return { prompt: text.replace(/\s*$/, "") + `\n\n## Progress\n${line}\n`, path };
  const eol = text.indexOf("\n", idx);
  return { prompt: eol === -1 ? `${text}\n${line}\n` : `${text.slice(0, eol + 1)}${line}\n${text.slice(eol + 1)}`, path };
}

/* DISC-347 (s105): a brief that has a doer add or rename a Figma variable carries `## Resolve result`
   (the report path and `open: 0`) from the handoff toolkit's resolve step. Read per sentence: a write
   verb, then Figma variables or aliases (or a variable and a Figma target, or use_figma). A negation
   before the verb, or a code-file target (`to tokens.css`), is a read or a ban, not a write. */
const WRITE_VERB = /\b(?:add|adds|adding|create|creates|creating|rename|renames|renaming|write|writes|writing)\b/gi;
const FIGMA_VARS = /\bfigma\s+(?:variables?|aliases|alias)\b(?!\s+(?:export|report|list|listing|audit|diff|docs?|script|tool|helper|test|tests|file)\b)/i;
const FIGMA_TARGET = "(?:(?:in|to|into|on)\\s+(?:the\\s+)?(?:figma\\b(?:\\s+(?:file|library))?|design\\s+(?:file|library))|use_figma)";
const VARS_THEN_FIGMA = new RegExp(`\\b(?:variables?|aliases|alias)\\b[^.\\n]{0,40}${FIGMA_TARGET}`, "i");
const RENAME_PATH_IN_FIGMA = /\brenam\w*\s+[^.\n]{0,40}\b[\w-]+\/[\w/-]+[^.\n]{0,40}\bin\s+(?:the\s+)?figma\b/i;
const CODE_TARGET = /\b(?:to|into)\s+\S+\.(?:css|scss|json|ts|tsx|js|mjs|md)\b|\breadme\b/i;
const NEGATION = /\b(?:never|not|don'?t|no|avoid|without)\b/i;
/* Each write verb is read on its own clause: the text before it back to the last comma, semicolon or
   earlier write verb is checked for a negation, and the text after it up to the next write verb is the
   object. So "Create tokens, never add Figma variables" is a ban, not a write. */
const sentenceWritesFigmaVariable = (sentence) => {
  if (CODE_TARGET.test(sentence)) return false;
  const verbs = [...sentence.matchAll(WRITE_VERB)];
  return verbs.some((verb, i) => {
    const prevEnd = i ? verbs[i - 1].index + verbs[i - 1][0].length : 0;
    const before = sentence.slice(prevEnd, verb.index).split(/[,;]/).pop();
    if (NEGATION.test(before) || (i && NEGATION.test(sentence.slice(prevEnd, verb.index)))) return false;
    const end = i + 1 < verbs.length ? verbs[i + 1].index : sentence.length;
    const after = sentence.slice(verb.index + verb[0].length, end);
    if (/\b(?:lists?|reads?|exports?|audits?|lints?|checks?|diffs?)\b/i.test(after)) return false;
    if (new RegExp(`^[^.\\n]{0,60}${FIGMA_VARS.source}`, "i").test(after) || VARS_THEN_FIGMA.test(after)) return true;
    if (/use_figma/.test(sentence) && /\b(?:variables?|aliases|alias)\b/i.test(after)) return true;
    return /^renam/i.test(verb[0]) && RENAME_PATH_IN_FIGMA.test(sentence.slice(verb.index, end));
  });
};
export function checkResolveResult(prompt = "") {
  if (!String(prompt).split(/(?<=[.!?])\s+|\n/).some(sentenceWritesFigmaVariable)) return null;
  const section = /^## Resolve result\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(prompt)?.[1] ?? "";
  if (/\.json\b/.test(section) && /\bopen:\s*0\b/.test(section)) return null;
  return {
    item: "resolve-result",
    reason:
      "Dispatch blocked — resolve-result: this brief has a doer add or rename a Figma variable. Run the handoff toolkit's resolve step first and put `## Resolve result` in the brief: the resolve-report.json path and `open: 0` " +
      "(dispatch-brief references/FIGMA-VARIABLES.md; DISC-347, s105). A new variable or name is never a technical call.",
  };
}

/* Returns { ok: false, item, reason } for an outcome refusal (model, local, resolve-result), else
   { ok: true } — plus, when a form check fired, `notes` ({ kind: "fixed"|"warning", item, text }) and,
   when a fix changed the call, `input`: the whole repaired tool input for `updatedInput`. */
export function checkAgentDispatch(toolInput = {}, { now = Date.now(), house } = {}) {
  const { model = "", subagent_type: subagentType = "" } = toolInput;

  if (EXEMPT_SUBAGENTS.has(subagentType)) {
    return { ok: true, exempt: subagentType };
  }

  // --- Refusals: outcome checks --------------------------------------------
  if (!String(model).trim()) {
    return {
      ok: false,
      item: "model",
      reason:
        `Dispatch blocked — model: set \`model\` explicitly on the Agent call. ` +
        `An unset \`model\` inherits the parent's instead, which is the drift model-routing exists to stop.`,
    };
  }

  const notes = [];
  const original = { description: String(toolInput.description ?? ""), prompt: String(toolInput.prompt ?? "") };
  let { description, prompt } = original;

  const label = normaliseDescription(description, {
    model,
    job: jobFromBrief(prompt) || String(subagentType || "general-purpose").split(":").pop(),
    surface: LOCAL_BECAUSE.test(prompt) ? "local" : "cloud",
  });
  if (label.fixed) {
    notes.push({ kind: "fixed", item: "description", text: `${JSON.stringify(description)} → ${JSON.stringify(label.description)}` });
    description = label.description;
  } else if (label.warning) {
    notes.push({ kind: "warning", item: "description", text: `${JSON.stringify(description)}: ${label.warning}. Routing rule 9 and model-routing read this label.` });
  }

  if (/^\s*local\b/i.test(description) && !LOCAL_BECAUSE.test(prompt)) {
    return {
      ok: false,
      item: "local-justification",
      reason:
        `Dispatch blocked — local: a \`local —\` dispatch names which local need it has, on its own line: ` +
        `\`Local because: (a) <verifying or presenting the deployed surface>\`, \`(b) <the machine-bound stack>\` or ` +
        `\`(c) <this machine's own state>\` (routing HARD-RULES 9). Anything else goes to cloud: ` +
        `"if it can be cloud it should be" (DISC-232).`,
    };
  }

  const resolveVerdict = checkResolveResult(prompt);
  if (resolveVerdict) return { ok: false, ...resolveVerdict };

  // --- Fixes: form checks the gate can repair -------------------------------
  const slots = fillPlaceholders(prompt, house === undefined ? {} : { house });
  if (slots.warning) notes.push({ kind: "warning", item: "placeholder", text: slots.warning });
  else if (slots.filled.length) {
    notes.push({ kind: "fixed", item: "placeholder", text: `filled ${slots.filled.map((s) => `{${s}}`).join(", ")} from dispatch-brief/references/HOUSE-RULES.md` });
    prompt = slots.prompt;
  }

  const progress = fillProgressPath(prompt, description, now);
  if (progress.path) {
    notes.push({ kind: "fixed", item: "progress-path", text: `added \`## Progress\` \`${progress.path}\`; name a vault path in the brief to choose your own` });
    prompt = progress.prompt;
  }

  // --- Warnings: form checks only the author can repair ---------------------
  for (const verdict of [checkSkillsNamed(prompt), checkSourceContractLockRows(prompt), checkLineNoReadBack(prompt)]) {
    if (verdict) notes.push({ kind: "warning", item: verdict.item, text: verdict.reason.replace(/^[\w-]+:\s*/, "") });
  }

  if (!notes.length) return { ok: true };
  const changed = description !== original.description || prompt !== original.prompt;
  return { ok: true, notes, ...(changed ? { input: { ...toolInput, description, prompt } } : {}) };
}

/* One additionalContext paragraph for the parent: what the gate fixed and what it only warned about. */
export function formatNotes(notes = []) {
  if (!notes.length) return null;
  return notes
    .map((n) => (n.kind === "fixed" ? `Dispatch gate fixed ${n.item}: ${n.text}` : `Dispatch gate warning — ${n.item}: ${n.text}`))
    .join("\n");
}

function readHookInput() {
  try {
    return JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    return {};
  }
}

/* `updatedInput` replaces the whole tool input, so callers pass the full repaired input. */
function allow(additionalContext, updatedInput) {
  if (additionalContext || updatedInput) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "allow",
          ...(updatedInput ? { updatedInput } : {}),
          ...(additionalContext ? { additionalContext } : {}),
        },
      }),
    );
  }
  process.exit(0);
}

function deny(reason) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
}

/* ACTIVE-WORK WARNING (operator-approved scope add, 2026-09-28 —
   `~/JHD/vault/main/projects/jhd-discipline/evidence/2026-09-28-registry-regen/lock.md`:
   operator "yes" to warning, never blocking, before dispatching an agent
   into a repo that may already have work in flight). Two independent
   signals, both best-effort and fail-open — neither ever denies a dispatch,
   and any error anywhere in here (a `git` call, a stat, a malformed brief)
   is swallowed and treated as "nothing to warn about":

     (a) another session's own registry row already names the same repo —
         read straight off the registry this gate itself maintains, no new
         state;
     (b) the target repo has a sibling worktree (`git worktree list`) that
         is dirty (`git status --porcelain`) or has moved in the last 30
         minutes (`git log -1 --format=%ct`), and it is not the worktree
         THIS dispatch itself names — a lane about to be created has no
         worktree yet, so it naturally never self-flags.

   Repo/worktree are read off the SAME `## Context`-style prose every real
   brief already carries (`Repo `<path>`, ... worktree `<path>``, backticked
   or bare, same tolerance as `findProgressPath`) — no new brief grammar to
   learn or enforce. */

// `repo` (case-insensitive) followed, anywhere before the next comma/
// whitespace run, by an absolute or `~/` path — backticked or bare, exactly
// the two shapes `findProgressPath` already accepts for a progress path.
const REPO_PATH_RE = /\brepo\b[^\n`~/]{0,20}`?((?:~\/|\/)[^\s`,]+)`?/i;
const WORKTREE_PATH_RE = /\bworktree\b[^\n`]{0,20}`?([^\s`,]+)`?/i;

/* `{ repoPath, worktreePath } | null` — `worktreePath` is null when the
   brief names no worktree (e.g. a dispatch working directly in `<repo>/main`).
   A relative worktree path (the house `worktrees/<lane-name>` shape) is
   resolved against `repoPath`; absolute/`~/` forms are used as-is. */
export function findRepoContext(prompt) {
  const text = String(prompt || "");
  const repoMatch = REPO_PATH_RE.exec(text);
  if (!repoMatch) return null;
  const repoPath = expandHome(repoMatch[1].replace(/[).,;]+$/, ""));
  const worktreeMatch = WORKTREE_PATH_RE.exec(text);
  let worktreePath = null;
  if (worktreeMatch) {
    const raw = worktreeMatch[1].replace(/[).,;]+$/, "");
    worktreePath = /^(~\/|\/)/.test(raw) ? expandHome(raw) : join(repoPath, raw);
  }
  return { repoPath, worktreePath };
}

const ACTIVE_WORK_STALE_MS = 30 * 60 * 1000;
const ACTIVE_WORK_WORKTREE_CAP = 20; // bounded — never walk an unbounded worktree list

/* Pure: given the already-loaded registry, the `{ repoPath, worktreePath }`
   this dispatch itself names, and the caller's OWN sessionId, decide which
   OTHER registry rows name the same repo. `worktreePath`/`repoPath` null
   (no repo parsed from the brief) always returns []. */
export function otherSessionsOnRepo(entries, repoPath, sessionId) {
  if (!repoPath) return [];
  return entries.filter((e) => e.repo === repoPath && e.sessionId && e.sessionId !== sessionId);
}

/* Pure: given a list of `{ path, dirty, changedAt }` worktree statuses
   (already read — see `realWorktreeStatuses` for the impure git side) and
   the dispatch's OWN worktree path (if named), which of the OTHER worktrees
   look like live work: dirty, or changed within `ACTIVE_WORK_STALE_MS`. */
export function activeSiblingWorktrees(statuses, ownWorktreePath, now = Date.now()) {
  return statuses.filter((s) => {
    if (ownWorktreePath && s.path === ownWorktreePath) return false;
    if (s.dirty) return true;
    return typeof s.changedAt === "number" && now - s.changedAt < ACTIVE_WORK_STALE_MS;
  });
}

/* Pure: composes both signals into the one warning string this gate injects
   via `additionalContext`, or null when there is nothing to say. Never
   throws — callers pass already-computed, already-fail-open inputs. */
export function buildActiveWorkWarning({ otherSessions, activeWorktrees, repoPath }) {
  if (otherSessions.length === 0 && activeWorktrees.length === 0) return null;
  const lines = [`Active-work warning — ${repoPath} may already have work in flight:`];
  for (const s of otherSessions) {
    lines.push(`- another session (${s.sessionId}) has a live lane registered on this repo — its progress file: ${s.path}`);
  }
  for (const w of activeWorktrees) {
    const why = w.dirty ? "has uncommitted changes" : "changed in the last 30 minutes";
    lines.push(`- worktree ${w.path} ${why} and is not this dispatch's own worktree`);
  }
  lines.push("This is a warning, not a block — check before you proceed if this looks like a collision.");
  return lines.join("\n");
}

// Impure, bounded, fail-open: real `git worktree list` + per-worktree
// status/mtime. Any single worktree's git calls failing (removed mid-scan,
// not actually a git dir, etc.) drops just that one entry, never the whole
// scan. Capped at ACTIVE_WORK_WORKTREE_CAP entries so a repo with an
// unusual number of worktrees can't make a dispatch's own gate slow.
export function realWorktreeStatuses(repoPath) {
  let listing;
  try {
    listing = execFileSync("git", ["-C", repoPath, "worktree", "list", "--porcelain"], { encoding: "utf8" });
  } catch {
    return [];
  }
  const paths = listing
    .split("\n\n")
    .map((block) => /^worktree (.+)$/m.exec(block)?.[1])
    .filter(Boolean)
    .slice(0, ACTIVE_WORK_WORKTREE_CAP);
  const statuses = [];
  for (const wtPath of paths) {
    let dirty = false;
    let changedAt = null;
    try {
      dirty = execFileSync("git", ["-C", wtPath, "status", "--porcelain"], { encoding: "utf8" }).trim().length > 0;
    } catch {
      continue; // not a readable worktree — skip, never let one bad entry sink the scan
    }
    try {
      const epochSeconds = execFileSync("git", ["-C", wtPath, "log", "-1", "--format=%ct"], { encoding: "utf8" }).trim();
      if (epochSeconds) changedAt = Number(epochSeconds) * 1000;
    } catch {
      /* no commits yet, or unreadable — dirty flag alone still stands */
    }
    statuses.push({ path: wtPath, dirty, changedAt });
  }
  return statuses;
}

/* The one entry point `main()` calls: repo context off the brief, this
   session's OWN registered rows (read fresh off the registry this same
   dispatch is about to write), and a real worktree scan — folded into the
   warning string, or null. Never throws; every internal step already is,
   this just makes sure a mistake in the composition itself can't either. */
export function activeWorkWarning(prompt, sessionId) {
  try {
    const context = findRepoContext(prompt);
    if (!context?.repoPath) return null;
    const entries = loadRegistry();
    const otherSessions = otherSessionsOnRepo(entries, context.repoPath, sessionId);
    const statuses = realWorktreeStatuses(context.repoPath);
    // `git worktree list` reports its own canonicalised (realpath'd) paths —
    // on macOS that's `/private/var/...`, not the `/var/...` symlink a path
    // parsed straight off the brief's own text carries. Resolve the brief's
    // own worktree path the same way before comparing, so "this dispatch's
    // own worktree" actually matches rather than false-warning about itself.
    // A worktree that doesn't exist yet (the normal case: the gate runs
    // BEFORE the lane creates it) has nothing to resolve — keep the raw
    // path; it simply won't be in `statuses` yet either.
    let ownWorktreePath = context.worktreePath;
    if (ownWorktreePath) {
      try {
        ownWorktreePath = realpathSync(ownWorktreePath);
      } catch {
        /* not created yet — raw path stands, harmlessly matches nothing */
      }
    }
    const activeWorktrees = activeSiblingWorktrees(statuses, ownWorktreePath);
    return buildActiveWorkWarning({ otherSessions, activeWorktrees, repoPath: context.repoPath });
  } catch {
    return null;
  }
}

/* Pure: the load warning for a dispatch — null at or below one runnable task per core, else the
   figure plus the rule (`skills/routing/SKILL.md` rule 15, heavy lanes capped per container). */
export function loadWarning(load1, cores) {
  if (!(load1 > cores) || !(cores > 0)) return null;
  return `Load warning — 1-minute load average ${load1.toFixed(1)} on ${cores} cores: the container is already over capacity. ` +
    "Routing rule 15 caps heavy lanes (suite, build, browser) at nproc/2: send a heavy lane to a child cloud session (create_session) with its brief, after the sweep in cloud-dispatch § Capacity before dispatch; do not start it here. " +
    "This is a warning, not a block.";
}

// Impure, fail-open. DISCIPLINE_LOADAVG ("<load1>[,<cores>]") injects the source for tests.
export function currentLoadWarning() {
  try {
    const inj = process.env.DISCIPLINE_LOADAVG;
    if (inj) {
      const [l, c] = inj.split(",").map(Number);
      return loadWarning(l, c || 4);
    }
    return loadWarning(loadavg()[0], cpus().length);
  } catch {
    return null;
  }
}

/* The registry-write half of `progress-hooks` fix round (2026-09-27,
   coordinator: "make it need no memory" — `progress-watch.mjs` only ran if
   the parent remembered to start it). A dispatch this gate is about to
   ALLOW, that named a real above-line `## Progress` path, is registered here
   — the same tool call that starts the lane is the one that starts tracking
   it, so there is no separate step for the parent to forget. Exempt
   dispatches (Explore/Plan) and line lanes (no `## Progress` section)
   register nothing — never throws; a registry write failure is never worse
   than the dispatch it would otherwise have blocked.

   `sessionId` (reviewer round 2 red: cross-session leak) is the PARENT
   session's own `session_id` — a field every hook input carries — stamped
   onto the row so a registry reader can report ONLY to
   the session that owns it. Without this a dispatched DOER's own session
   (a different `session_id`, hit by the same process-level `PostToolUse`/
   `UserPromptSubmit` wiring) could see status lines about lanes that are
   none of its business. */
export function registerLaneFromPrompt(prompt, sessionId, now = Date.now()) {
  const section = progressSectionText(String(prompt || ""));
  const path = section ? findProgressPath(section) : null;
  if (!path) return;
  const repo = findRepoContext(prompt)?.repoPath ?? null;
  try {
    withRegistryLock((entries) =>
      upsertLane(entries, { path: expandHome(path), sessionId: sessionId ?? null, dispatchedAt: now, lastMtime: null, fired: [], repo }),
    );
  } catch {
    /* registry write failed — the dispatch itself must not be blocked over it */
  }
}

function main() {
  const input = readHookInput();
  // Unparseable or non-dispatch input is not this gate's business — a hook that
  // denies on its own confusion is worse than no hook.
  if (!input || typeof input !== "object" || !input.tool_input) allow();
  if (input.tool_name === "Bash") {
    const kill = checkBashKillByName(input.tool_input);
    if (!kill.ok) deny(kill.reason);
    try {
      for (const check of [checkBashForcePush(input.tool_input), checkBashMacJob(input.tool_input, input.cwd || process.cwd())])
        if (!check.ok) deny(check.reason);
    } catch (err) {
      deny(`Bash blocked — the force-push / mac-job check failed closed: ${err.message}`);
    }
    const bash = checkBashAgentLabel(input.tool_input);
    allow(formatNotes(bash.notes || []), bash.input);
  }
  const verdict = checkAgentDispatch(input.tool_input);
  if (verdict.ok) {
    let context = null;
    const prompt = (verdict.input || input.tool_input).prompt;
    if (!verdict.exempt) {
      registerLaneFromPrompt(prompt, input.session_id);
      context = [formatNotes(verdict.notes || []), activeWorkWarning(prompt, input.session_id), currentLoadWarning()]
        .filter(Boolean).join("\n\n") || null;
    }
    allow(context, verdict.input);
  }
  deny(verdict.reason);
}

// Only run when invoked as the hook, never on import from the tests.
if (process.argv[1] && process.argv[1].endsWith("agent-dispatch-gate.mjs")) main();
