#!/usr/bin/env node
/* Thread-end sweep (ruling `lane-end-sweep`, 2026-09-21). The thread runs this
   on every completion notification. It never touches anything the job
   didn't leave behind: a `next start`/`next-server`/`next dev` process
   listening on a TCP port >= 3220 (resolved via `lsof`, never a process on
   3210 or 3211, and never one not listening), Playwright/headless Chromium,
   or any shell whose argv contains the session's task-output directory path.

   Safety fences, all required before anything is ever swept:
   - **own pid / ancestor pid** — the sweep never stops itself or the shell
     that launched it (or any process between it and init); computed by
     walking `ps -o ppid=` up from `process.pid` before matching starts.
   - **younger than 60s** — a shell that matches "argv references the
     session dir" but was spawned less than a minute ago is skipped, since
     it may be the sweep's own freshly-spawned invocation rather than a real
     leftover.
   - **cross-session guard on next servers and Playwright/headless
     Chromium** — a young process (< 30 min) with a live parent (ppid != 1)
     belongs to another lane running alongside this one, not this lane's own
     leftover; matched only when orphaned (reparented to launchd, ppid == 1)
     or old enough (>= 30 min) that any owning lane is long done.

   Exit 0 always. Nothing else is ever killed. Node built-ins only.

   Usage:
     node thread-sweep.mjs --session-dir <path> [--dry-run]
     node thread-sweep.mjs --worktrees <repo> [--dry-run]
     node thread-sweep.mjs --clean-artifacts <worktree>... [--dry-run]

   `--clean-artifacts` mode (backlog 157, lesson `cloud-shared-clone-and-disk`,
   2026-10-09): for a landed or stopped lane, removes `node_modules` and `.next`
   from each named worktree and nothing else. A target must be a linked worktree
   (its `.git` is a FILE); a root clone (`.git` is a directory), a path with no
   `.git`, or a symlink is refused, so source and the shared design-system root
   clone are never touched.

   `--worktrees <repo>` mode (ruling `eight-class-ledger` / lesson
   `never-remove-a-worktree-by-pattern`, 2026-09-21): lists worktrees under
   `<repo>/worktrees/` whose branch is merged into `origin/main` and removes
   only those. Refuses any path outside `worktrees/` — `main` (and any
   release clone or mirror) can never be a target, whatever its branch name.

   Registry backstop (`progress-hooks` fix round, 2026-09-27): the default
   (non-`--worktrees`) mode also purges any `progress-registry.json` entry
   whose progress file (or, if never created, dispatch time) is older than
   24 hours. `progress-registry-cleanup.mjs`, wired to `SubagentStop`, is the
   PRIMARY removal path — this is the backstop for a lane whose doer session
   crashed or was force-stopped without ever firing that hook, so its entry
   would otherwise sit in the registry forever, nagging on every check.
*/
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { withRegistryLock } from "../bin/progress-registry.mjs";

// --- pure matcher: testable with a fake process/port table -----------------

// ps etime is [[DD-]HH:]MM:SS. Parse to whole seconds.
export function parseEtimeSeconds(etime) {
  let rest = etime;
  let days = 0;
  if (rest.includes("-")) {
    const [d, r] = rest.split("-");
    days = Number(d) || 0;
    rest = r;
  }
  const parts = rest.split(":").map(Number);
  let h = 0;
  let m = 0;
  let s = 0;
  if (parts.length === 3) [h, m, s] = parts;
  else if (parts.length === 2) [m, s] = parts;
  else if (parts.length === 1) [s] = parts;
  return days * 86400 + h * 3600 + m * 60 + s;
}

// The session-dir rule only ever sweeps a shell — `sh`/`bash`/`zsh`, path
// stripped, leading `-` (login shell marker) stripped. Any other process
// whose argv happens to mention the session dir (an editor, `tail`, a
// `node` script reading a file under it) is left alone.
const SHELL_BASENAMES = new Set(["sh", "bash", "zsh"]);

export function shellExecutableBasename(argv) {
  const first = argv.trim().split(/\s+/)[0] || "";
  const stripped = first.startsWith("-") ? first.slice(1) : first;
  return stripped.split("/").pop();
}

// A next server or Playwright/headless Chromium process only ever belongs to
// THIS lane's leftovers when it's either orphaned (reparented to launchd,
// ppid === 1) or old enough (>= 30 min) that any owning lane is long done. A
// young process with a live parent is another session's lane running
// alongside this one.
const CROSS_SESSION_AGE_SECONDS = 30 * 60;

export function isOrphanOrOld(proc) {
  return proc.ppid === 1 || parseEtimeSeconds(proc.etime) >= CROSS_SESSION_AGE_SECONDS;
}

/**
 * @param {{pid: number, ppid: number, etime: string, argv: string}} proc
 * @param {Map<number, number[]>} listeningPortsByPid  pid -> [ports]
 * @param {string} sessionDir
 * @param {Set<number>} excludePids  own pid + every ancestor pid up to init
 * @returns {{match: boolean, reason?: string, port?: number}}
 */
export function matchProcess(proc, listeningPortsByPid, sessionDir, excludePids = new Set()) {
  if (excludePids.has(proc.pid)) {
    return { match: false, reason: "excluded: own pid or ancestor of the sweep" };
  }

  const argv = proc.argv;
  const ports = listeningPortsByPid.get(proc.pid) || [];
  const isNextProcess = /\bnext-server\b|\bnext\s+(start|dev)\b/.test(argv);

  if (isNextProcess) {
    const sweepablePort = ports.find((p) => p >= 3220 && p <= 3299);
    if (sweepablePort !== undefined) {
      if (!isOrphanOrOld(proc)) {
        return {
          match: false,
          reason: "excluded: next server has a live parent and is under 30 min old (another lane)",
        };
      }
      return { match: true, reason: "next server on swept port", port: sweepablePort };
    }
    // A next process not listening, or listening only on 3210/3211/<3220,
    // is never swept — no match, whatever else is true about it.
    return { match: false };
  }

  if (/chromium_headless_shell|ms-playwright/.test(argv)) {
    if (!isOrphanOrOld(proc)) {
      return {
        match: false,
        reason: "excluded: browser has a live parent and is under 30 min old (another lane)",
      };
    }
    return { match: true, reason: "playwright / headless chromium" };
  }

  if (sessionDir && argv.includes(sessionDir)) {
    const base = shellExecutableBasename(argv);
    if (!SHELL_BASENAMES.has(base)) {
      // Any process whose argv happens to mention the session dir — an
      // editor, `tail`, `node <script under the session dir>` — is never
      // swept; only a shell invoked to run something there is.
      return { match: false, reason: `not a shell (leading executable "${base || "?"}")` };
    }
    const ageSeconds = parseEtimeSeconds(proc.etime);
    if (ageSeconds < 60) {
      return { match: false, reason: "excluded: shell younger than 60s" };
    }
    return { match: true, reason: "shell referencing session dir" };
  }

  // A doer's own polling shell — `until … pgrep …; do sleep …; done` (or the
  // `while` spelling) — left running past turn end. Cross-session guard,
  // same shape as the next-server/Playwright branches above: an operator's
  // own long-running keepalive loop (a live parent, under 30 min old, not
  // naming this session's dir) must never match just because its argv
  // happens to contain pgrep/sleep/a loop keyword — only orphaned (ppid 1),
  // old enough (>= 30 min) or explicitly this session's own (dir in argv)
  // is swept.
  if (isWaitLoopShell(argv)) {
    const base = shellExecutableBasename(argv);
    if (!SHELL_BASENAMES.has(base)) {
      return { match: false, reason: `not a shell (leading executable "${base || "?"}")` };
    }
    const ageSeconds = parseEtimeSeconds(proc.etime);
    if (ageSeconds < 60) {
      return { match: false, reason: "excluded: shell younger than 60s" };
    }
    const namesThisSession = Boolean(sessionDir && argv.includes(sessionDir));
    if (!isOrphanOrOld(proc) && !namesThisSession) {
      return {
        match: false,
        reason: "excluded: wait-loop shell has a live parent, is under 30 min old, and does not name this session — could be an operator keepalive or another lane",
      };
    }
    return { match: true, reason: "doer's own wait loop (until/while … pgrep … do sleep)" };
  }

  return { match: false };
}

// A `until`/`while` shell loop polling a process with `pgrep` and sleeping
// between checks — the shape a doer writes by hand to "wait until done"
// instead of using Monitor/`run_in_background` (`doer-rules.md` § You are
// the doer: "no polling loops or detached shells"). Matched on the presence
// of `pgrep` and `sleep` together with a loop keyword, not the exact
// spelling, so paraphrased variants are still caught.
export function isWaitLoopShell(argv) {
  return /\b(until|while)\b/.test(argv) && /\bpgrep\b/.test(argv) && /\bsleep\b/.test(argv);
}

// --- real-world data gathering ----------------------------------------------

function listProcesses() {
  // pid, parent pid, elapsed time, full argv — one process per line.
  const out = execFileSync("ps", ["-axo", "pid,ppid,etime,args"], { encoding: "utf8" });
  const lines = out.split("\n").slice(1); // drop header
  const procs = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const [, pidStr, ppidStr, etime, argv] = m;
    procs.push({ pid: Number(pidStr), ppid: Number(ppidStr), etime, argv });
  }
  return procs;
}

function listListeningPorts() {
  // pid -> [ports], TCP LISTEN only.
  const map = new Map();
  let out;
  try {
    out = execFileSync("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN"], { encoding: "utf8" });
  } catch {
    // lsof exits non-zero when it finds nothing to list; treat as empty.
    return map;
  }
  const lines = out.split("\n").slice(1);
  for (const line of lines) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 9) continue;
    const pid = Number(cols[1]);
    const nameCol = cols[cols.length - 1]; // e.g. *:3220 or 127.0.0.1:3220
    const portMatch = nameCol.match(/:(\d+)(\s|$)/);
    if (!pid || !portMatch) continue;
    const port = Number(portMatch[1]);
    if (!map.has(pid)) map.set(pid, []);
    map.get(pid).push(port);
  }
  return map;
}

// --- own pid + ancestor pids, up to init -------------------------------------

function getPpid(pid) {
  try {
    const out = execFileSync("ps", ["-o", "ppid=", "-p", String(pid)], { encoding: "utf8" }).trim();
    const ppid = Number(out);
    return Number.isFinite(ppid) && ppid > 0 ? ppid : null;
  } catch {
    return null;
  }
}

function collectSelfAndAncestors(pid) {
  const seen = new Set([pid]);
  let current = pid;
  for (let i = 0; i < 200; i++) {
    const ppid = getPpid(current);
    if (!ppid || seen.has(ppid)) break;
    seen.add(ppid);
    if (ppid === 1) break; // init — stop climbing
    current = ppid;
  }
  return seen;
}

// --- worktree mode (ruling `eight-class-ledger` / lesson
// `never-remove-a-worktree-by-pattern`, 2026-09-21): lists worktrees under
// `<repo>/worktrees/` whose branch is merged into origin/main and removes
// only those. Refuses any path outside `worktrees/` and refuses `main` (by
// path or by branch name) explicitly — never a grep/pattern sweep. ------------

/**
 * @param {string} repo  absolute repo root (the dir holding `.bare`/`main`/`worktrees`)
 * @param {{path: string, branch: string|null}[]} worktrees  from `git worktree list`
 * @param {string[]} mergedBranches  branch names merged into origin/main
 * @returns {{path: string, branch: string, reason: string}[]}  worktrees safe to remove
 */
export function worktreesToRemove(repo, worktrees, mergedBranches) {
  const merged = new Set(mergedBranches);
  const worktreesDir = resolve(repo, "worktrees") + sep;
  const out = [];
  for (const wt of worktrees) {
    const path = resolve(wt.path);
    if (!path.startsWith(worktreesDir)) {
      // Refused: not under worktrees/ — this covers `main`, `.bare`, and any
      // release-* or mirror clone sitting alongside worktrees/.
      continue;
    }
    if (!wt.branch || wt.branch === "main") {
      // Refused: no branch resolved, or (defensively) named `main` even
      // though a `main`-named worktree can never live under worktrees/.
      continue;
    }
    if (!merged.has(wt.branch)) continue;
    out.push({ path: wt.path, branch: wt.branch, reason: `merged into origin/main` });
  }
  return out;
}

/** Parse `git worktree list --porcelain` output into {path, branch}[]. */
export function parseWorktreePorcelain(text) {
  const entries = [];
  let current = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("worktree ")) {
      if (current) entries.push(current);
      current = { path: line.slice("worktree ".length).trim(), branch: null };
    } else if (line.startsWith("branch ") && current) {
      // "branch refs/heads/<name>"
      current.branch = line.slice("branch ".length).trim().replace(/^refs\/heads\//, "");
    }
  }
  if (current) entries.push(current);
  return entries;
}

function listWorktreesReal(repo) {
  const out = execFileSync("git", ["-C", repo, "worktree", "list", "--porcelain"], {
    encoding: "utf8",
  });
  return parseWorktreePorcelain(out);
}

function listMergedBranchesReal(repo) {
  let out;
  try {
    out = execFileSync(
      "git",
      ["-C", repo, "branch", "--format=%(refname:short)", "--merged", "origin/main"],
      { encoding: "utf8" },
    );
  } catch {
    return [];
  }
  return out
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

function runWorktreeSweep(repo, dryRun) {
  const worktrees = listWorktreesReal(repo);
  const merged = listMergedBranchesReal(repo);
  const targets = worktreesToRemove(repo, worktrees, merged);
  if (targets.length === 0) {
    console.log("thread-sweep --worktrees: nothing to remove");
    process.exit(0);
  }
  for (const t of targets) {
    const action = dryRun ? "would remove" : "removed";
    console.log(`worktree=${t.path} branch=${t.branch} reason="${t.reason}" action=${action}`);
    if (!dryRun) {
      try {
        execFileSync("git", ["-C", repo, "worktree", "remove", t.path]);
      } catch (err) {
        console.log(`worktree=${t.path} action=failed error="${err.message}"`);
      }
    }
  }
  process.exit(0);
}

// --- artifact mode (backlog 157): drop rebuildable node_modules/.next ----------

export const REBUILDABLE_DIRS = ["node_modules", ".next"];

/** Why a path may not be cleaned, or null when it is a linked worktree. */
export function artifactRefusal(path) {
  let git;
  try {
    if (lstatSync(path).isSymbolicLink()) return "symlinked worktree path: never followed";
  } catch {
    return "no such path";
  }
  try {
    // lstat above covers only the last component; a symlinked parent folder lands on someone else's tree.
    if (realpathSync(path) !== path) return "symlinked parent folder in the path: never followed";
  } catch {
    return "no such path";
  }
  try {
    git = lstatSync(join(path, ".git"));
  } catch {
    return "no .git: not a git worktree";
  }
  if (git.isDirectory()) return "root clone (.git is a directory): never a target";
  if (!git.isFile()) return "unexpected .git entry";
  let pointer = "";
  try {
    pointer = readFileSync(join(path, ".git"), "utf8");
  } catch {
    return "unreadable .git file";
  }
  // A linked worktree's pointer is one line, `gitdir: <repo>/.git/worktrees/<name>`, and that directory exists.
  const m = /^gitdir:[ \t]*(\S+)\s*$/.exec(pointer);
  if (!m || !/[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.test(m[1]))
    return "the .git pointer is not under .git/worktrees: not a linked worktree";
  try {
    if (!statSync(resolve(path, m[1])).isDirectory()) throw new Error("not a directory");
  } catch {
    return "the .git pointer's target does not exist: not a live linked worktree";
  }
  return null;
}

function runArtifactSweep(paths, dryRun) {
  if (paths.length === 0) console.log("thread-sweep --clean-artifacts: no worktree paths given");
  for (const raw of paths) {
    const path = resolve(raw);
    const refusal = artifactRefusal(path);
    if (refusal) {
      console.log(`worktree=${path} action=refused reason="${refusal}"`);
      continue;
    }
    for (const name of REBUILDABLE_DIRS) {
      const dir = join(path, name);
      let st;
      try {
        st = lstatSync(dir);
      } catch {
        continue;
      }
      if (st.isSymbolicLink()) {
        console.log(`worktree=${path} dir=${name} action=refused reason="symlink"`);
        continue;
      }
      console.log(`worktree=${path} dir=${name} action=${dryRun ? "would remove" : "removed"}`);
      if (!dryRun) rmSync(dir, { recursive: true, force: true });
    }
  }
  process.exit(0);
}

// --- registry backstop (progress-hooks fix round, 2026-09-27) ---------------

export const REGISTRY_STALE_MS = 24 * 60 * 60 * 1000;

/**
 * Pure: which registry entries are stale enough for the backstop to drop —
 * `statLookup(path)` -> mtimeMs | null, injected so tests never touch real
 * files. An entry is stale once its progress file's own mtime (or, absent a
 * file, its `dispatchedAt`) is `maxAgeMs` or older — the primary removal
 * path (`SubagentStop`) should always beat this to it; this only ever
 * catches what that one missed.
 * @returns {{path: string}[]} the entries to remove
 */
export function staleRegistryEntries(entries, now, maxAgeMs, statLookup) {
  return entries.filter((e) => {
    const mtime = statLookup(e.path) ?? e.dispatchedAt;
    return now - mtime >= maxAgeMs;
  });
}

function realStatLookup(path) {
  try {
    return existsSync(path) ? statSync(path).mtimeMs : null;
  } catch {
    return null;
  }
}

function sweepStaleRegistryEntries(dryRun) {
  let stale;
  try {
    stale = withRegistryLock((entries) => {
      const found = staleRegistryEntries(entries, Date.now(), REGISTRY_STALE_MS, realStatLookup);
      if (found.length === 0 || dryRun) return { entries, stale: found };
      const staleSet = new Set(found.map((e) => e.path));
      return { entries: entries.filter((e) => !staleSet.has(e.path)), stale: found };
    }).stale;
  } catch {
    return; // no registry, or unreadable — nothing to purge, never an error
  }
  if (!stale || stale.length === 0) return;
  for (const e of stale) {
    console.log(`registry path=${e.path} action=${dryRun ? "would purge" : "purged"} reason="stale > 24h, SubagentStop cleanup never fired"`);
  }
  // The purge itself already ran inside withRegistryLock above (when !dryRun) — same
  // lock-held read-mutate-write as every other registry writer, so this backstop can never
  // race a concurrent register/check/cleanup and clobber it.
}

// --- main --------------------------------------------------------------------

function parseArgs(argv) {
  const args = { sessionDir: null, dryRun: false, worktreesRepo: null, artifactPaths: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--session-dir") args.sessionDir = argv[++i];
    else if (argv[i] === "--dry-run") args.dryRun = true;
    else if (argv[i] === "--worktrees") args.worktreesRepo = argv[++i];
    else if (argv[i] === "--clean-artifacts") {
      args.artifactPaths = [];
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) args.artifactPaths.push(argv[++i]);
    }
  }
  return args;
}

function main() {
  const { sessionDir, dryRun, worktreesRepo, artifactPaths } = parseArgs(process.argv.slice(2));
  if (artifactPaths) {
    runArtifactSweep(artifactPaths, dryRun);
    return;
  }
  if (worktreesRepo) {
    runWorktreeSweep(resolve(worktreesRepo), dryRun);
    return;
  }
  const procs = listProcesses();
  const portsByPid = listListeningPorts();
  const excludePids = collectSelfAndAncestors(process.pid);

  let any = false;
  for (const proc of procs) {
    const result = matchProcess(proc, portsByPid, sessionDir, excludePids);
    if (!result.match) continue;
    any = true;
    const action = dryRun ? "would stop" : "stopped";
    const portPart = result.port !== undefined ? ` port=${result.port}` : "";
    const argvSnippet = proc.argv.slice(0, 80);
    console.log(
      `pid=${proc.pid} age=${proc.etime}${portPart} argv="${argvSnippet}" reason="${result.reason}" action=${action}`,
    );
    if (!dryRun) {
      try {
        process.kill(proc.pid, "SIGTERM");
      } catch (err) {
        console.log(`pid=${proc.pid} action=failed error="${err.message}"`);
      }
    }
  }

  if (!any) {
    console.log("thread-sweep: nothing to stop");
  }

  sweepStaleRegistryEntries(dryRun);

  process.exit(0);
}

if (process.argv[1] && (process.argv[1].endsWith("thread-sweep.mjs") || process.argv[1].endsWith("lane-sweep.mjs"))) {
  main();
}
