/* system-source-staged — DISC-519. The system-source rules (lib/system-source-lib.mjs) on what a commit will hold: the staged
   markup, plus what the same command stages before it commits (`git add <paths|-A|.|-u> && git commit`, `git commit -a`),
   read from the working tree, since a PreToolUse gate runs before the command does. Each added, copied, modified or renamed
   file is judged against its text at HEAD (the old path for a rename; a copy is new), so only what the commit adds counts.
   A staged change to an install ledger (.discipline/system-installs.json) must carry only entries the install hook recorded on
   this machine, and, for one it recorded in this thread, the tool call behind it in the transcript. Used by commit-gate; returns sentences
   naming the file and the fix, [] when clean or on any git error. */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { HOW, MARKUP, changeProblems, systemOf, toolCalls } from "./system-source-lib.mjs";
import { LEDGER_RE, ledgerProblems } from "./system-installs.mjs";
import { shellCommands } from "./git-command-target.mjs";

/* Whether two texts share half their lines or more. */
function similar(a, b) {
  const la = String(a || "").split("\n").map((l) => l.trim()).filter(Boolean), lb = new Set(String(b || "").split("\n").map((l) => l.trim()).filter(Boolean));
  return la.length > 0 && la.filter((l) => lb.has(l)).length / Math.max(la.length, lb.size) >= 0.5;
}

const git = (cwd, args) => spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const COMMIT_VALUED = new Set(["-m", "--message", "-F", "--file", "-C", "--reuse-message", "-c", "--reedit-message", "--author", "--date", "-t", "--template", "--fixup", "--squash", "--cleanup", "--trailer", "--pathspec-from-file"]);
/* What a command line stages on the way to its commit, as working-tree reads: [{ cwd, specs, tracked, whole }] per `git add`
   or `git stage` (-A or -u with no path: the whole tree, from any folder) and per path a `git commit <path>` takes; and
   whether the commit takes every tracked change (-a, --all). Only commands up to the first `git commit` count. */
export function stagingOf(command, baseCwd) {
  const adds = [];
  for (const { words: w, cwd } of shellCommands(String(command || ""), baseCwd)) {
    const i = w.findIndex((x) => basename(x) === "git");
    if (i < 0) continue;
    let at = cwd, k = i + 1;
    while (k < w.length && w[k].startsWith("-")) { if (w[k] === "-C" && w[k + 1]) { at = resolve(at, w[k + 1]); k += 2; } else if (w[k] === "-c") k += 2; else k++; }
    if (w[k] === "update-index") { const specs = w.slice(k + 1).filter((x) => !x.startsWith("-")); if (specs.length) adds.push({ cwd: at, specs, tracked: false }); }
    if (w[k] === "add" || w[k] === "stage") {
      const rest = w.slice(k + 1);
      const flags = rest.filter((x) => x.startsWith("-") && x !== "--"), specs = rest.filter((x) => !x.startsWith("-"));
      const all = flags.some((f) => /^(-A|--all|--no-ignore-removal)$/.test(f)), tracked = flags.some((f) => /^(-u|--update)$/.test(f));
      if (specs.length) adds.push({ cwd: at, specs, tracked });
      else if (all || tracked) adds.push({ cwd: at, specs: ["."], tracked, whole: true });
    }
    if (w[k] === "commit") {
      const args = w.slice(k + 1), specs = [];
      let all = false;
      for (let n = 0; n < args.length; n++) {
        const x = args[n];
        if (x === "--") { specs.push(...args.slice(n + 1)); break; }
        if (COMMIT_VALUED.has(x)) { n++; continue; }
        if (/^--[\w-]+=/.test(x)) continue;
        if (x === "--all") { all = true; continue; }
        if (/^-[a-zA-Z]+$/.test(x)) { if (x.includes("a")) all = true; if (/[mFCct]$/.test(x)) n++; continue; } // a bundle ending in a flag that takes a value
        if (!x.startsWith("-")) specs.push(x);
      }
      if (specs.length) adds.push({ cwd: at, specs, tracked: true });
      return { adds, all };
    }
  }
  return { adds, all: false };
}

/* transcript: the thread's transcript, or a function giving it (read only when a ledger change is in play); session: its id. */
export function stagedSystemProblems(cwd, { command = "", transcript = null, session = "" } = {}) {
  const top = git(cwd, ["rev-parse", "--show-toplevel"]);
  if (top.status !== 0) return [];
  const root = top.stdout.trim();
  const files = new Map(); // path -> { status, from, worktree }
  const list = git(root, ["diff", "--cached", "--name-status", "-M", "--diff-filter=ACMR", "-z"]);
  if (list.status !== 0) return [];
  const parts = list.stdout.split("\0").filter(Boolean);
  for (let i = 0; i < parts.length; ) {
    const status = parts[i++];
    const from = /^[RC]/.test(status) ? parts[i++] : null;
    files.set(parts[i++], { status, from, worktree: false });
  }
  const { adds, all } = stagingOf(command, cwd);
  const pending = (dir, specs, tracked) => {
    const st = git(dir, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", ...specs]);
    if (st.status !== 0) return;
    const ps = st.stdout.split("\0").filter(Boolean);
    for (let i = 0; i < ps.length; i++) {
      const code = ps[i].slice(0, 2), path = ps[i].slice(3);
      if (/R|C/.test(code[0])) i++; // the next entry is the rename's old path
      if (code.includes("D") || (tracked && code === "??")) continue;
      const prev = files.get(path);
      files.set(path, { status: code === "??" || code[0] === "A" ? "A" : prev?.status === "A" ? "A" : "M", from: prev?.from || null, worktree: true });
    }
  };
  for (const a of adds) pending(a.whole ? root : a.cwd, a.specs, a.tracked);
  if (all) pending(root, ["."], true);
  // A file moved with plain `mv` shows as a deletion and a new file; the new one keeps the history of a deleted file of its
  // name only when it is mostly that file (half its lines or more, as git's own rename detection reads a move).
  const deleted = git(root, ["diff", "--name-only", "--diff-filter=D", "-z", "HEAD"]).stdout?.split("\0").filter(Boolean) || [];
  let calls;
  const thread = () => (calls === undefined ? (calls = toolCalls((typeof transcript === "function" ? transcript() : transcript) || "")) : calls);
  const out = [];
  for (const [path, { worktree }] of files) {
    if (!LEDGER_RE.test(path)) continue;
    const after = worktree ? (() => { try { return readFileSync(join(root, path), "utf8"); } catch { return ""; } })() : git(root, ["show", `:${path}`]).stdout || "";
    const head = git(root, ["show", `HEAD:${path}`]);
    out.push(...ledgerProblems(join(root, path, "..", ".."), path, head.status === 0 ? head.stdout : "", after, { session, calls: transcript == null ? null : thread }));
  }
  for (const [path, { status, from: was, worktree }] of files) {
    if (!MARKUP.test(path)) continue;
    const file = join(root, path);
    const sys = systemOf(file);
    if (!sys) continue;
    let after;
    if (worktree) { try { after = readFileSync(file, "utf8"); } catch { continue; } }
    else { const shown = git(root, ["show", `:${path}`]); if (shown.status !== 0) continue; after = shown.stdout; }
    const from = was || (status === "A" ? deleted.find((d) => basename(d) === basename(path) && !files.has(d) && similar(git(root, ["show", `HEAD:${d}`]).stdout, after)) || null : null);
    // A copy is a new file, judged as one; a rename keeps the history of its old path.
    const old = /^C/.test(status) || (status === "A" && !from) ? null : git(root, ["show", `HEAD:${from || path}`]);
    out.push(...changeProblems(file, old?.status === 0 ? old.stdout : "", after, sys));
  }
  return out.length ? [...out, HOW] : [];
}
