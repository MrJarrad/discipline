#!/usr/bin/env node
/* PreToolUse (Bash) — DISC-475. A vault branch is checked for list drift when it is pushed, so the merge gate is never the
   first place a stale "Next free number", a wrong status or a row left under ## Open shows. Retrospective of 11 Dec 2026:
   three vault PRs failed list-drift-check only at the merge gate, after their review had been requested.
   Acts on `git push` from a vault clone (origin MrJarrad/jhd-vault) on a branch other than main: fetches origin/main,
   reads the lists of HEAD and of origin/main (only *.md under projects/ and coordinator/, because the vault's media is
   gigabytes), and denies the push when HEAD adds a failing finding over origin/main. That is the comparison the merge
   gate asks for (`list-drift-check --vault <head> --new-vs <fresh origin/main>`), made one step earlier, when the
   thread can still fix it. Any fetch, export or parse error passes silently: a push is never stranded by this gate. */
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitTarget } from "../scripts/lib/git-command-target.mjs";
import { newFailingFindings, formatFinding } from "../scripts/list-drift-check.mjs";

const VAULT_ORIGIN = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)mrjarrad\/jhd-vault(?:\.git)?\/?$/i;
const PATHS = [":(glob)projects/**/*.md", ":(glob)coordinator/*.md"];

const git = (cwd, args, extra = {}) => spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", ...extra });

/* Writes the lists of `rev` into `dest`. False when the export fails. */
export function exportLists(repo, rev, dest) {
  const a = spawnSync("git", ["-C", repo, "archive", rev, "--", ...PATHS], { maxBuffer: 256 * 1024 * 1024 });
  if (a.status !== 0) return false;
  return spawnSync("tar", ["-x", "-C", dest], { input: a.stdout }).status === 0;
}

/* The failing findings HEAD adds over a freshly fetched origin/main, or null when it cannot be told. */
export function addedFindings(repo) {
  if (git(repo, ["fetch", "--quiet", "origin", "main"], { timeout: 60000 }).status !== 0) return null;
  const tmp = mkdtempSync(join(tmpdir(), "vault-push-gate-"));
  try {
    const [head, base] = [join(tmp, "head"), join(tmp, "base")];
    for (const d of [head, base]) spawnSync("mkdir", ["-p", d]);
    if (!exportLists(repo, "HEAD", head) || !exportLists(repo, "origin/main", base)) return null;
    return newFailingFindings(head, base, []);
  } catch { return null; } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/* A push that sends nothing new from HEAD: a deletion, a dry run, or only main named (the lists are checked on branches that become PRs). */
export function skipsPush(args) {
  if (args.some((a) => a === "--delete" || a === "-d" || a === "--dry-run" || a === "-n" || /^:/.test(a))) return true;
  const refs = args.filter((a) => !a.startsWith("-")).slice(1);
  return refs.length > 0 && refs.every((r) => r.split(":")[0].replace(/^\+/, "") === "main");
}

function main() {
  let input = {};
  try { input = JSON.parse(readFileSync(0, "utf8") || "{}"); } catch { process.exit(0); }
  /* gitTarget reads every push in the line (a skippable one can sit beside one that sends the branch): the line is gated unless all skip. */
  const dir = gitTarget(input.tool_input?.command || "", input.cwd || process.cwd(), (w, k) => w[k] === "push" && !skipsPush(w.slice(k + 1)));
  if (dir === null) process.exit(0);
  const origin = git(dir, ["config", "--get", "remote.origin.url"]);
  if (origin.status !== 0 || !VAULT_ORIGIN.test(origin.stdout.trim())) process.exit(0);
  const branch = git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]).stdout.trim();
  if (!branch || branch === "main") process.exit(0);
  const added = addedFindings(dir);
  if (!added?.length) process.exit(0);
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason:
        `Vault push gate: this branch adds ${added.length} list-drift finding(s) over a fresh origin/main, and the merge gate would refuse the PR on them. ` +
        `${added.map(formatFinding).join(" | ")}. Fix them on this branch (merge origin/main first if another PR moved the lists, then \`node <plugin>/hooks/scripts/list-drift-check.mjs --vault <worktree> --fix\` ` +
        `or re-add a row with row-add.mjs), commit, and push again. Ask for the review after the push goes through.`,
    },
  }));
}

if (process.argv[1] && process.argv[1].endsWith("vault-push-gate.mjs")) main();
