/* system-source-staged — DISC-518. The system-source rules (lib/system-source-lib.mjs) on a commit's staged markup: each added,
   copied, modified or renamed file is judged on its staged text against its text at HEAD (the old path for a rename), so only
   what the commit adds counts. Used by commit-gate; returns sentences naming the file and the fix, [] when clean or on any git
   error. */
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { HOW, MARKUP, changeProblems, systemOf } from "./system-source-lib.mjs";

const git = (cwd, args) => spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

export function stagedSystemProblems(cwd) {
  const top = git(cwd, ["rev-parse", "--show-toplevel"]);
  if (top.status !== 0) return [];
  const root = top.stdout.trim();
  const list = git(root, ["diff", "--cached", "--name-status", "-M", "--diff-filter=ACMR", "-z"]);
  if (list.status !== 0) return [];
  const parts = list.stdout.split("\0").filter(Boolean);
  const out = [];
  for (let i = 0; i < parts.length; ) {
    const status = parts[i++];
    const from = /^[RC]/.test(status) ? parts[i++] : null;
    const path = parts[i++];
    if (!path || !MARKUP.test(path)) continue;
    const file = join(root, path);
    const sys = systemOf(file);
    if (!sys) continue;
    const after = git(root, ["show", `:${path}`]);
    if (after.status !== 0) continue;
    // A copy is a new file, judged as one; a rename keeps the history of its old path.
    const old = /^[AC]/.test(status) ? null : git(root, ["show", `HEAD:${from || path}`]);
    out.push(...changeProblems(file, old?.status === 0 ? old.stdout : "", after.stdout, sys));
  }
  return out.length ? [...out, HOW] : [];
}
