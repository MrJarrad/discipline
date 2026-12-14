/* system-source-staged — DISC-518. The system-source rules (lib/system-source-lib.mjs) on what a commit will hold: the staged
   markup, plus what the same command stages before it commits (`git add <paths|-A|.|-u> && git commit`, `git commit -a`),
   read from the working tree, since a PreToolUse gate runs before the command does. Each added, copied, modified or renamed
   file is judged against its text at HEAD (the old path for a rename; a copy is new), so only what the commit adds counts.
   An installed claim is checked against the thread's transcript when one is given. Used by commit-gate; returns sentences
   naming the file and the fix, [] when clean or on any git error. */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { HOW, MARKUP, changeProblems, systemOf } from "./system-source-lib.mjs";
import { shellCommands } from "./git-command-target.mjs";

const git = (cwd, args) => spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/* What a command line stages on the way to its commit: [{ cwd, specs, tracked }] per `git add`, and whether the commit takes
   every tracked change (-a, --all). Only commands before the first `git commit` count. */
export function stagingOf(command, baseCwd) {
  const adds = [];
  for (const { words: w, cwd } of shellCommands(String(command || ""), baseCwd)) {
    const i = w.findIndex((x) => basename(x) === "git");
    if (i < 0) continue;
    let at = cwd, k = i + 1;
    while (k < w.length && w[k].startsWith("-")) { if (w[k] === "-C" && w[k + 1]) { at = join(at, w[k + 1]); k += 2; } else if (w[k] === "-c") k += 2; else k++; }
    if (w[k] === "add") {
      const rest = w.slice(k + 1);
      const flags = rest.filter((x) => x.startsWith("-") && x !== "--"), specs = rest.filter((x) => !x.startsWith("-"));
      adds.push({ cwd: at, specs: flags.some((f) => /^(-A|--all|--no-ignore-removal)$/.test(f)) || !specs.length ? ["."] : specs, tracked: flags.some((f) => /^(-u|--update)$/.test(f)) });
    }
    if (w[k] === "commit") return { adds, all: w.slice(k + 1).some((x) => x === "--all" || /^-[a-zA-Z]*a[a-zA-Z]*$/.test(x)) };
  }
  return { adds, all: false };
}

export function stagedSystemProblems(cwd, { command = "", transcript = null } = {}) {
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
  for (const a of adds) pending(a.cwd, a.specs, a.tracked);
  if (all) pending(root, ["."], true);
  const out = [];
  for (const [path, { status, from, worktree }] of files) {
    if (!MARKUP.test(path)) continue;
    const file = join(root, path);
    const sys = systemOf(file);
    if (!sys) continue;
    let after;
    if (worktree) { try { after = readFileSync(file, "utf8"); } catch { continue; } }
    else { const shown = git(root, ["show", `:${path}`]); if (shown.status !== 0) continue; after = shown.stdout; }
    // A copy is a new file, judged as one; a rename keeps the history of its old path.
    const old = /^[AC]/.test(status) ? null : git(root, ["show", `HEAD:${from || path}`]);
    out.push(...changeProblems(file, old?.status === 0 ? old.stdout : "", after, sys, { transcript }));
  }
  return out.length ? [...out, HOW] : [];
}
