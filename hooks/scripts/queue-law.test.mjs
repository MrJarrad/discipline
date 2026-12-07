// Per-queue behaviour and mechanism checks, one file; each block is block-scoped so helpers do not collide.
// Run: node --test hooks/scripts/queue-law.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { lintLessonLedger, namedRulingsFromChangedEntry, topChangedEntry } from "./lesson-ledger.mjs";
import { matchProcess, parseEtimeSeconds, parseWorktreePorcelain, shellExecutableBasename, worktreesToRemove } from "./thread-sweep.mjs";
import { spawnSync } from "node:child_process";
import { checkAgentDispatch, checkComponentSystemProgress, checkLineNoReadBack, checkSkillsNamed, checkSourceContractLockRows } from "../bin/agent-dispatch-gate.mjs";
import { GRANDFATHERED, duplicateRowNumbers, rowWritten } from "./queue-write-check.mjs";
import { replaceRowById } from "./thread-end.mjs";
import { readLoaded } from "./skill-text.mjs"; // a SKILL.md path reads as the loaded skill: body + linked references

// ======== queue-1820-law ========
{
// The 1.82.0 queue: two operator rulings banked 2026-09-16 — fresh-context-per-task and
// cheapest-artefact-first — encoded whole across every surface each ruling names. One test
// per surface row, asserting the rule's own sentence at its own home so a later edit that
// softens or drops one fails here.

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");
const carries = (file, sentence) =>
  assert.ok(
    flat(read(file)).includes(flat(sentence)),
    `${file} no longer carries: ${sentence}`,
  );

// --- version bump ------------------------------------------------------------
// Converted on touch (1.83.0, gates-assert-mechanism-not-values-2026-09-19): a
// gate pinning "== 1.82.0" re-anchors on every later release. The mechanism —
// both files carry one matching semver, at or past 1.82.0 — is what's
// asserted; the exact current number is queue-1830's fixture to check.

test("plugin.json and marketplace.json carry one matching semver, at or past 1.82.0", () => {
  const plugin = JSON.parse(read(".claude-plugin/plugin.json"));
  const marketplace = JSON.parse(read(".claude-plugin/marketplace.json"));
  const semver = /^\d+\.\d+\.\d+$/;
  assert.match(plugin.version, semver);
  assert.equal(plugin.version, marketplace.plugins[0].version);
  const [major, minor] = plugin.version.split(".").map(Number);
  assert.ok(major > 1 || (major === 1 && minor >= 82), `${plugin.version} regressed before 1.82.0`);
});
}

// ======== queue-1830-law ========
{
// The 1.83.0 queue: one operator ruling banked 2026-09-16 (dated 2026-09-19) —
// gates-assert-mechanism-not-values — encoded whole across every surface the
// ruling names. One test per surface row, asserting the rule's own sentence at
// its own home so a later edit that softens or drops one fails here.

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");
const carries = (file, sentence) =>
  assert.ok(
    flat(read(file)).includes(flat(sentence)),
    `${file} no longer carries: ${sentence}`,
  );

// --- version bump ------------------------------------------------------------
// Retro-applied at 1.84.0 touch (doer-rules.md: a pinning gate converts on
// touch, same as the 1.82.0 test's pin converted in 1.83.0).

test("plugin.json and marketplace.json carry one matching semver, at or past 1.83.0", () => {
  const plugin = JSON.parse(read(".claude-plugin/plugin.json"));
  const marketplace = JSON.parse(read(".claude-plugin/marketplace.json"));
  const semver = /^\d+\.\d+\.\d+$/;
  assert.match(plugin.version, semver);
  assert.equal(plugin.version, marketplace.plugins[0].version);
  const [major, minor] = plugin.version.split(".").map(Number);
  assert.ok(major > 1 || (major === 1 && minor >= 83), `${plugin.version} regressed before 1.83.0`);
});
}

// ======== queue-1840-law ========
{
// The 1.84.0 queue: two operator rulings banked — review-after-sign-off-2026-09-19
// (look-lane review moves from concurrent to after the operator's yes) and
// brief-carries-operator-words-2026-09-18 (a hoverboard-session ruling, queued
// since the 18th, wrongly set to `skipped` during 1.83.0, restored to `queued`
// by the parent) — encoded whole across every surface each ruling names. One
// test per surface row, asserting the rule's own sentence at its own home so a
// later edit that softens or drops one fails here.

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");
const carries = (file, sentence) =>
  assert.ok(
    flat(read(file)).includes(flat(sentence)),
    `${file} no longer carries: ${sentence}`,
  );

// --- version bump ------------------------------------------------------------

test("plugin.json and marketplace.json carry one matching semver, at or past 1.84.0", () => {
  const plugin = JSON.parse(read(".claude-plugin/plugin.json"));
  const marketplace = JSON.parse(read(".claude-plugin/marketplace.json"));
  const semver = /^\d+\.\d+\.\d+$/;
  assert.match(plugin.version, semver);
  assert.equal(plugin.version, marketplace.plugins[0].version);
  const [major, minor] = plugin.version.split(".").map(Number);
  assert.ok(major > 1 || (major === 1 && minor >= 84), `${plugin.version} regressed before 1.84.0`);
});
}

// ======== queue-1850-law ========
{
// The 1.85.0 queue: one operator ruling encoded whole —
// accuracy-before-the-link-2026-09-20 ("What we want is accuracy in build" +
// two addenda). Four changes: (a) the coverage ledger replaces the deviation
// table and generalises to every contract, (b) one contract unit per lane at
// any model, (c) layout examples become a page x state x device table before
// build, (d) pixel proof at the operator's framing, never computed style.
// One test per surface row, asserting the rule's own sentence at its own home
// so a later edit that softens or drops one fails here.

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");
const carries = (file, sentence) =>
  assert.ok(
    flat(read(file)).includes(flat(sentence)),
    `${file} no longer carries: ${sentence}`,
  );

// --- version bump ------------------------------------------------------------

test("plugin.json and marketplace.json carry one matching semver, at or past 1.85.0", () => {
  const plugin = JSON.parse(read(".claude-plugin/plugin.json"));
  const marketplace = JSON.parse(read(".claude-plugin/marketplace.json"));
  const semver = /^\d+\.\d+\.\d+$/;
  assert.match(plugin.version, semver);
  assert.equal(plugin.version, marketplace.plugins[0].version);
  const [major, minor] = plugin.version.split(".").map(Number);
  assert.ok(major > 1 || (major === 1 && minor >= 85), `${plugin.version} regressed before 1.85.0`);
});
}

// ======== queue-1860-law ========
{
// The 1.86.0 queue: one operator ruling encoded whole — brief-is-the-lever-2026-09-20
// ("nothing that complex about frontend work that the right and accurate brief and
// information wouldn't be easy enough for cheaper models" + the refinement asking for
// "a review of the brief before it's finalised ... to interrogate a brief before it's
// picked up by an agent"). Brief interrogation: a fixed question set, run by a cheap
// read-only agent (or the parent inline for line) before any non-trivial
// dispatch, findings fix the brief, and model escalation after a failed lane requires
// the brief already passed interrogation. One test per surface row, asserting the
// rule's own sentence at its own home so a later edit that softens or drops one fails
// here.

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");
const carries = (file, sentence) =>
  assert.ok(
    flat(read(file)).includes(flat(sentence)),
    `${file} no longer carries: ${sentence}`,
  );

// --- version bump ------------------------------------------------------------

test("plugin.json and marketplace.json carry one matching semver, at or past 1.86.0", () => {
  const plugin = JSON.parse(read(".claude-plugin/plugin.json"));
  const marketplace = JSON.parse(read(".claude-plugin/marketplace.json"));
  const semver = /^\d+\.\d+\.\d+$/;
  assert.match(plugin.version, semver);
  assert.equal(plugin.version, marketplace.plugins[0].version);
  const [major, minor] = plugin.version.split(".").map(Number);
  assert.ok(major > 1 || (major === 1 && minor >= 86), `${plugin.version} regressed before 1.86.0`);
});
}

// ======== queue-1870-law ========
{
// The 1.87.0 queue: two operator rulings encoded whole.
//
// (1) sonnet-default-ceiling (2026-09-21) — "if there are types of work generally that
// models perform best at and whether the right brief would mean sonnet should be
// absolutely fine for most of the type of work we are currently doing across all
// sessions and projects. should sonnet be the highest default?" -> "Yes". `sonnet` is
// the default for every dispatched doer; `haiku` for mechanical work. Superseded at
// 1.94.0 (row 130 item 9, operator 2026-09-24: "there shouldn't be a ceiling as such,
// it's more about having a default and using the right model for the job") — the old
// "opus only for two named cases" allowlist is replaced by "any tier may run as a
// child when the job shape calls for it, justified in `## Interrogated`."
//
// (2) doer read-back (2026-09-21) — "would it make sense to also introduce brief
// reading and playback with any question from the doer before commencing. I'm just
// conscious it's cheap to get the briefs clear, it's expensive to iterate or redo
// work." Every lane above line returns `## Read-back` and stops at
// `next: parent (go?)` before any edit; the parent's answer/go continues the same
// agent in the same context — the one non-red resume allowed.
//

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");
const carries = (file, sentence) =>
  assert.ok(
    flat(read(file)).includes(flat(sentence)),
    `${file} no longer carries: ${sentence}`,
  );
const lacks = (file, sentence) =>
  assert.ok(
    !flat(read(file)).includes(flat(sentence)),
    `${file} still carries the retired wording: ${sentence}`,
  );

// --- version bump ------------------------------------------------------------

test("plugin.json and marketplace.json carry one matching semver, at or past 1.87.0", () => {
  const plugin = JSON.parse(read(".claude-plugin/plugin.json"));
  const marketplace = JSON.parse(read(".claude-plugin/marketplace.json"));
  const semver = /^\d+\.\d+\.\d+$/;
  assert.match(plugin.version, semver);
  assert.equal(plugin.version, marketplace.plugins[0].version);
  const [major, minor] = plugin.version.split(".").map(Number);
  assert.ok(major > 1 || (major === 1 && minor >= 87), `${plugin.version} regressed before 1.87.0`);
});
}

// ======== queue-1880-law ========
{
// The 1.88.0 queue: lane progress files (2026-09-21, `lane-progress-file`) and
// the release gate scoped to the rulings a release names.
//
// (1) lane-progress-file — "can we update discipline so progress isn't so
// blind?" -> "Yes". Every lane above trivial keeps a progress file at the
// path the brief names (default `<job evidence dir>/progress.md`). The doer
// appends one timestamped line at each fixed milestone: read-back returned ·
// red test written · cause found · green · gates green · uploaded/pushed. The
// parent reads the file on any operator status ask. Time cap: no new
// milestone for 30 minutes -> the parent stops the lane and re-briefs a fresh
// agent from the last recorded milestone. Milestones never replace the
// evidence return.
//
// (2) release-gate scoping — hooks/scripts/lesson-ledger.mjs refused a
// version bump while ANY fleet/rulings/*.md in the vault was `queued`,
// including rulings from unrelated sessions. Scoped: a release commit is
// refused only if a ruling CHANGED.txt's top entry names (`[[stem]]` or a
// `fleet/rulings/<stem>.md` path) is still `queued`; other queued rulings are
// a warning, never a refusal. The ledger lint itself (lintLessonLedger) is
// unchanged in its unscoped default; the scoping is additive via
// `namedRulings`, wired in commit-gate.mjs.
//

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");
const carries = (file, sentence) =>
  assert.ok(
    flat(read(file)).includes(flat(sentence)),
    `${file} no longer carries: ${sentence}`,
  );

// --- release gate: scoped to the rulings CHANGED.txt's top entry names -----

test("lintLessonLedger stays unscoped by default — every queued ruling still blocks a release", () => {
  const root = mkdtempSync(join(tmpdir(), "queue-1880-ledger-"));
  try {
    mkdirSync(join(root, "fleet", "rulings"), { recursive: true });
    writeFileSync(join(root, "fleet", "rulings", "unrelated.md"), "---\nname: fixture\nencoded: queued\n---\n\nbody\n");
    const result = lintLessonLedger(root, { release: "1.88.0" });
    assert.equal(result.ok, false, "the ledger lint's own contract is unchanged");
    assert.equal(result.queued.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("gate scoping: a fixture vault with one queued unrelated ruling passes when it is not named", () => {
  const root = mkdtempSync(join(tmpdir(), "queue-1880-ledger-"));
  try {
    mkdirSync(join(root, "fleet", "rulings"), { recursive: true });
    writeFileSync(
      join(root, "fleet", "rulings", "2026-09-19-unrelated-topic.md"),
      "---\nname: fixture\nencoded: queued\n---\n\nbody\n",
    );
    const changedTop = "1.88.0 — ships [[2026-09-21-lane-progress-file]] only.";
    const named = namedRulingsFromChangedEntry(topChangedEntry(changedTop));
    const result = lintLessonLedger(root, { release: "1.88.0", namedRulings: named });
    assert.equal(result.ok, true, "an unrelated queued ruling is a warning, not a refusal");
    assert.equal(result.queued.length, 0);
    assert.equal(result.queuedWarning.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("gate scoping: a fixture vault with one queued NAMED ruling fails", () => {
  const root = mkdtempSync(join(tmpdir(), "queue-1880-ledger-"));
  try {
    mkdirSync(join(root, "fleet", "rulings"), { recursive: true });
    writeFileSync(
      join(root, "fleet", "rulings", "2026-09-21-lane-progress-file.md"),
      "---\nname: fixture\nencoded: queued\n---\n\nbody\n",
    );
    const changedTop = "1.88.0 — ships [[2026-09-21-lane-progress-file]] only.";
    const named = namedRulingsFromChangedEntry(topChangedEntry(changedTop));
    const result = lintLessonLedger(root, { release: "1.88.0", namedRulings: named });
    assert.equal(result.ok, false, "the named ruling still blocks the release");
    assert.equal(result.queued.length, 1);
    assert.match(result.queued[0].file, /2026-09-21-lane-progress-file\.md$/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("commit-gate.mjs wires CHANGED.txt's top entry into the ledger gate via namedRulings", () => {
  const gate = flat(read("hooks/bin/commit-gate.mjs"));
  assert.match(gate, /namedRulingsFromChangedEntry/);
  assert.match(gate, /topChangedEntry/);
  assert.match(gate, /namedRulings/);
});

// --- version bump -------------------------------------------------------------

test("plugin.json and marketplace.json carry one matching semver, at or past 1.88.0", () => {
  const plugin = JSON.parse(read(".claude-plugin/plugin.json"));
  const marketplace = JSON.parse(read(".claude-plugin/marketplace.json"));
  const semver = /^\d+\.\d+\.\d+$/;
  assert.match(plugin.version, semver);
  assert.equal(plugin.version, marketplace.plugins[0].version);
  const [major, minor] = plugin.version.split(".").map(Number);
  assert.ok(major > 1 || (major === 1 && minor >= 88), `${plugin.version} regressed before 1.88.0`);
});
}

// ======== queue-1900-law ========
{
// The 1.90.0 queue: thread-end sweep is a script; doers never poll (operator
// ruling 2026-09-21, `lane-end-sweep`) — on orphaned `until … sleep` loops
// from finished lanes: "can we do something to make sure they just [don't]
// stick around moving forward". (1) `doer-rules.md` § You are the doer gains
// a no-polling-loops / no-detached-shells rule, echoed one line in each doer
// agent file. (2) `hooks/scripts/thread-sweep.mjs`, run by the parent on every
// completion notification, stops next servers on ports >= 3220 (never
// 3210/3211), Playwright/headless Chromium, and any shell referencing the
// session's task-output directory. `routing`'s baton row and
// `skills/routing/references/OPERATOR-REPLIES.md`'s completion-notification step both name it,
// replacing the by-hand sweep sentence from 1.89.0's baton table.
//

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");
const carries = (file, sentence) =>
  assert.ok(
    flat(read(file)).includes(flat(sentence)),
    `${file} no longer carries: ${sentence}`,
  );

// --- thread-sweep.mjs: the port fence, unit-tested with a fake process table -

test("a next server on port 3220+, old enough, is matched and swept", () => {
  const proc = { pid: 100, ppid: 900, etime: "01:00:00", argv: "node .../next-server" };
  const ports = new Map([[100, [3220]]]);
  const result = matchProcess(proc, ports, "/session/dir");
  assert.equal(result.match, true);
  assert.equal(result.port, 3220);
});

test("a next process on port 3210 is never swept", () => {
  const proc = { pid: 101, ppid: 1, etime: "00:10:00", argv: "next-server (v14)" };
  const ports = new Map([[101, [3210]]]);
  assert.equal(matchProcess(proc, ports, "/session/dir").match, false);
});

test("a next process on port 3211 is never swept", () => {
  const proc = { pid: 102, ppid: 1, etime: "00:10:00", argv: "node bin/next start" };
  const ports = new Map([[102, [3211]]]);
  assert.equal(matchProcess(proc, ports, "/session/dir").match, false);
});

test("a next process not listening on any port is never swept", () => {
  const proc = { pid: 103, ppid: 1, etime: "00:05:00", argv: "next dev" };
  const ports = new Map(); // no listening entry
  assert.equal(matchProcess(proc, ports, "/session/dir").match, false);
});

test("a next process listening on both 3210 and 3220+, orphaned, is swept for the sweepable port only", () => {
  const proc = { pid: 104, ppid: 1, etime: "00:05:00", argv: "next-server" };
  const ports = new Map([[104, [3210, 3221]]]);
  const result = matchProcess(proc, ports, "/session/dir");
  assert.equal(result.match, true);
  assert.equal(result.port, 3221);
});

test("a next server under 30 min old with a live thread is skipped — another job's server", () => {
  const proc = { pid: 105, ppid: 900, etime: "00:05:00", argv: "node .../next-server" };
  const ports = new Map([[105, [3220]]]);
  const result = matchProcess(proc, ports, "/session/dir");
  assert.equal(result.match, false);
  assert.match(result.reason, /another lane/);
});

test("a next server orphaned (ppid 1) is matched even though it's young", () => {
  const proc = { pid: 106, ppid: 1, etime: "00:01:00", argv: "node .../next-server" };
  const ports = new Map([[106, [3220]]]);
  assert.equal(matchProcess(proc, ports, "/session/dir").match, true);
});

test("a next server with a live thread but 31 min old is matched", () => {
  const proc = { pid: 107, ppid: 900, etime: "00:31:00", argv: "node .../next-server" };
  const ports = new Map([[107, [3220]]]);
  assert.equal(matchProcess(proc, ports, "/session/dir").match, true);
});

test("headless chromium / playwright processes, old enough, are matched regardless of port", () => {
  const proc = {
    pid: 200,
    ppid: 900,
    etime: "01:00:00",
    argv: "/ms-playwright/chromium-1234/chrome-mac/chromium_headless_shell --headless",
  };
  assert.equal(matchProcess(proc, new Map(), "/session/dir").match, true);
});

test("a headless chromium under 30 min old with a live thread is skipped — another job's browser", () => {
  const proc = {
    pid: 201,
    ppid: 900,
    etime: "00:00:01",
    argv: "/ms-playwright/chromium-1234/chrome-mac/chromium_headless_shell --headless",
  };
  const result = matchProcess(proc, new Map(), "/session/dir");
  assert.equal(result.match, false);
  assert.match(result.reason, /another lane/);
});

test("a headless chromium orphaned (ppid 1) is matched even though it's young", () => {
  const proc = {
    pid: 202,
    ppid: 1,
    etime: "00:00:01",
    argv: "/ms-playwright/chromium-1234/chrome-mac/chromium_headless_shell --headless",
  };
  assert.equal(matchProcess(proc, new Map(), "/session/dir").match, true);
});

test("a headless chromium with a live thread but 31 min old is matched", () => {
  const proc = {
    pid: 203,
    ppid: 900,
    etime: "00:31:00",
    argv: "/ms-playwright/chromium-1234/chrome-mac/chromium_headless_shell --headless",
  };
  assert.equal(matchProcess(proc, new Map(), "/session/dir").match, true);
});

test("a shell whose argv contains the session dir is matched", () => {
  const proc = { pid: 300, etime: "02:00:00", argv: "bash -c until ... /session/dir/task" };
  assert.equal(matchProcess(proc, new Map(), "/session/dir").match, true);
});

test("an unrelated process is never matched", () => {
  const proc = { pid: 400, etime: "10:00:00", argv: "/usr/sbin/cupsd" };
  assert.equal(matchProcess(proc, new Map(), "/session/dir").match, false);
});

test("thread-sweep.mjs exits 0 and prints one line per matched process", () => {
  const script = read("hooks/scripts/thread-sweep.mjs");
  assert.match(script, /process\.exit\(0\)/);
  assert.match(script, /Node built-ins only/);
});

// --- self / ancestor / age safety fences ------------------------------------
// (the dry run first caught these: the sweep's own pid and its launching
// shell both matched "shell referencing session dir" and would have been
// killed on a real run)

test("the sweep's own pid is excluded even though its argv matches the session dir", () => {
  const proc = { pid: 500, etime: "00:00", argv: "node thread-sweep.mjs --session-dir /session/dir" };
  const excludePids = new Set([500, 499, 1]);
  const result = matchProcess(proc, new Map(), "/session/dir", excludePids);
  assert.equal(result.match, false);
  assert.match(result.reason, /own pid or ancestor/);
});

test("an ancestor pid (the shell that launched the sweep) is excluded", () => {
  const proc = { pid: 499, etime: "00:00", argv: "/bin/zsh -c ... /session/dir" };
  const excludePids = new Set([500, 499, 1]);
  const result = matchProcess(proc, new Map(), "/session/dir", excludePids);
  assert.equal(result.match, false);
  assert.match(result.reason, /own pid or ancestor/);
});

test("a shell matching the session dir but younger than 60s is skipped", () => {
  const proc = { pid: 600, etime: "00:45", argv: "/bin/zsh -c ... /session/dir" };
  const result = matchProcess(proc, new Map(), "/session/dir", new Set());
  assert.equal(result.match, false);
  assert.match(result.reason, /younger than 60s/);
});

test("a shell matching the session dir at exactly 60s is matched (boundary)", () => {
  const proc = { pid: 601, etime: "01:00", argv: "/bin/zsh -c ... /session/dir" };
  const result = matchProcess(proc, new Map(), "/session/dir", new Set());
  assert.equal(result.match, true);
});

test("a five-hour-old snapshot shell referencing the session dir is still swept as a real leftover", () => {
  const proc = {
    pid: 700,
    etime: "05:02:08",
    argv: "/bin/zsh -c source /Users/x/.claude/shell-snapshots/snapshot-zsh-178 && /session/dir/task",
  };
  const result = matchProcess(proc, new Map(), "/session/dir", new Set());
  assert.equal(result.match, true);
});

test("parseEtimeSeconds handles mm:ss, hh:mm:ss, and dd-hh:mm:ss forms", () => {
  assert.equal(parseEtimeSeconds("00:45"), 45);
  assert.equal(parseEtimeSeconds("01:00"), 60);
  assert.equal(parseEtimeSeconds("05:02:08"), 5 * 3600 + 2 * 60 + 8);
  assert.equal(parseEtimeSeconds("1-05:02:08"), 86400 + 5 * 3600 + 2 * 60 + 8);
});

// --- reviewer round 2, S1: session-dir rule scoped to shells only -----------
// `thread-sweep.mjs:76` matched any process whose argv contained the session
// dir — an editor or `tail` on a session file would have been killed. Fixed:
// the rule applies only when the argv's leading executable, path-stripped,
// is `sh`, `bash`, or `zsh`.

test("vim opened on a file under the session dir, 5h old, is never matched", () => {
  const proc = {
    pid: 800,
    etime: "05:00:00",
    argv: "vim /session/dir/notes.md",
  };
  const result = matchProcess(proc, new Map(), "/session/dir", new Set());
  assert.equal(result.match, false);
  assert.match(result.reason, /not a shell/);
});

test("a real /bin/zsh -c shell referencing the session dir, 5h old, is still matched", () => {
  const proc = {
    pid: 801,
    etime: "05:00:00",
    argv: "/bin/zsh -c source /Users/x/.claude/shell-snapshots/snapshot-zsh-178 && /session/dir/task",
  };
  const result = matchProcess(proc, new Map(), "/session/dir", new Set());
  assert.equal(result.match, true);
  assert.equal(result.reason, "shell referencing session dir");
});

test("a node script running under the session dir is never matched", () => {
  const proc = {
    pid: 802,
    etime: "05:00:00",
    argv: "node /session/dir/scratchpad/script.mjs",
  };
  const result = matchProcess(proc, new Map(), "/session/dir", new Set());
  assert.equal(result.match, false);
  assert.match(result.reason, /not a shell/);
});

test("shellExecutableBasename strips path and login-shell leading dash", () => {
  assert.equal(shellExecutableBasename("bash -c foo"), "bash");
  assert.equal(shellExecutableBasename("/bin/zsh -c foo"), "zsh");
  assert.equal(shellExecutableBasename("-zsh"), "zsh");
  assert.equal(shellExecutableBasename("node script.mjs"), "node");
});
}

// ======== queue-1910-law ========
{
// The 1.91.0 queue: the coverage ledger has eight row classes; reviewer
// sampling is stratified across classes; worktree removal is fenced
// (operator ruling 2026-09-21, `eight-class-ledger`: "i'm trying to
// understand why so much stuff is getting missed or not updated" — "is
// there anything else we're missing?" -> "yes to both"; lesson
// `never-remove-a-worktree-by-pattern`: a pattern-matched `git worktree
// remove --force` deleted four `main` trees).
//

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");

const EIGHT_CLASSES = [
  "Geometry and placement",
  "Tokens",
  "Copy",
  "Links and targets",
  "States, variants and prototype flows",
  "Behaviour annotations",
  "Semantics and a11y hints",
  "Absence",
];

// --- thread-sweep.mjs --worktrees: unit-tested against a fake worktree list --

test("a worktree under worktrees/ with a merged branch is removed", () => {
  const worktrees = [
    { path: "/repo/main", branch: "main" },
    { path: "/repo/worktrees/fix-abc-topic", branch: "fix/abc-topic" },
  ];
  const merged = ["fix/abc-topic"];
  const result = worktreesToRemove("/repo", worktrees, merged);
  assert.equal(result.length, 1);
  assert.equal(result[0].path, "/repo/worktrees/fix-abc-topic");
});

test("main is never a removal target, even if its branch name matched merged", () => {
  const worktrees = [{ path: "/repo/main", branch: "main" }];
  const result = worktreesToRemove("/repo", worktrees, ["main"]);
  assert.equal(result.length, 0);
});

test("a path outside worktrees/ (release clone, mirror) is never a target", () => {
  const worktrees = [
    { path: "/repo/release-1.90.0", branch: "release/1.90.0" },
    { path: "/repo/conformance-hidden", branch: "feat/conformance-hidden" },
  ];
  const merged = ["release/1.90.0", "feat/conformance-hidden"];
  const result = worktreesToRemove("/repo", worktrees, merged);
  assert.equal(result.length, 0);
});

test("a worktree under worktrees/ with an unmerged branch is not removed", () => {
  const worktrees = [{ path: "/repo/worktrees/fix-abc-topic", branch: "fix/abc-topic" }];
  const result = worktreesToRemove("/repo", worktrees, []);
  assert.equal(result.length, 0);
});

test("a worktree with no resolved branch (detached HEAD) is never removed", () => {
  const worktrees = [{ path: "/repo/worktrees/detached-abc", branch: null }];
  const result = worktreesToRemove("/repo", worktrees, []);
  assert.equal(result.length, 0);
});

test("a grep-style pattern match on the list is not how targets are chosen — only exact path containment under worktrees/ counts", () => {
  // A path that merely starts with the string "worktrees" but isn't actually
  // under the repo's worktrees/ directory (e.g. a sibling dir with a similar
  // name) must never be swept.
  const worktrees = [{ path: "/repo/worktrees-archive/old-fix", branch: "fix/old" }];
  const result = worktreesToRemove("/repo", worktrees, ["fix/old"]);
  assert.equal(result.length, 0);
});

test("parseWorktreePorcelain reads path + branch pairs from git worktree list --porcelain", () => {
  const text = [
    "worktree /repo/main",
    "HEAD abc123",
    "branch refs/heads/main",
    "",
    "worktree /repo/worktrees/fix-abc-topic",
    "HEAD def456",
    "branch refs/heads/fix/abc-topic",
    "",
  ].join("\n");
  const entries = parseWorktreePorcelain(text);
  assert.deepEqual(entries, [
    { path: "/repo/main", branch: "main" },
    { path: "/repo/worktrees/fix-abc-topic", branch: "fix/abc-topic" },
  ]);
});

test("thread-sweep.mjs supports --worktrees on the CLI surface", () => {
  const script = read("hooks/scripts/thread-sweep.mjs");
  assert.match(script, /--worktrees/);
  assert.match(script, /worktreesToRemove/);
});
}

// ======== queue-1920-law ========
{
// The 1.92.0 queue: six plugin changes plus the Change 1 additions from
// `2026-09-22-lessons-for-1-92.md` (operator: "i'd like to actually discuss
// these and get them actioned" / "go", with three adjustments on the same
// day: the Source-contract lock-row gate also refuses backticked mechanism
// identifiers in the quote cell; the skills-named gate check applies to
// every persona, not build verbs only; the portfolio CLAUDE.md DS-path fix
// is already merged (PR 149), not deferred), PLUS the parent's ledger-block
// ruling: `fleet/lessons/hoverboard-rounds-14-15-lessons-2026-09-21.md`
// items 1, 3, 5 and 6 are answered in this release too (items 2 and 4 are
// hoverboard-rig-specific, noted in the lesson file's own `## Encoding`
// section, not encoded as a general plugin rule).
//

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");

// --- Change 1: Source-contract lock-row gate --------------------------------

test("gate: a Source-contract lock row is refused outside the three kinds", () => {
  assert.equal(checkSourceContractLockRows("## Source contract\n## Locked decisions\n| # | Operator said (verbatim) | Source |\n| - | --- | --- |\n| 1 | \"x\" | recommended |").item, "lock-rows");
});

test("gate: a Source-contract quote carrying a backticked mechanism identifier is refused", () => {
  const prompt =
    "## Source contract\n## Locked decisions\n| # | Operator said (verbatim) | Source |\n| - | --- | --- |\n" +
    '| 1 | "bind `--nav-gap-md` here" | operator-round |';
  assert.equal(checkSourceContractLockRows(prompt).item, "lock-rows");
});

// --- Change 1 additions: skills-named gate is every persona, not build verbs -

test("agent-dispatch-gate's skills check runs unconditionally on every subagent_type, not gated by a persona/verb allowlist", () => {
  const script = read("hooks/bin/agent-dispatch-gate.mjs");
  const callSite = script.slice(script.indexOf("const skillsVerdict"), script.indexOf("const skillsVerdict") + 120);
  assert.doesNotMatch(callSite, /subagentType|persona/i);
  assert.match(script, /checkSkillsNamed/);
});

test("gate: reviewer/researcher/releaseops dispatches with no Skills: line warn, same as engineer (DISC-351 s5)", () => {
  for (const subagent_type of ["engineer", "ux-designer", "reviewer", "researcher", "releaseops"]) {
    const verdict = checkAgentDispatch({
      description: `cloud — ${subagent_type} (sonnet): do the thing`,
      model: "sonnet",
      subagent_type,
      prompt: "No skills line here at all.",
    });
    assert.equal(verdict.ok, true, subagent_type);
    assert.deepEqual(verdict.notes.map((n) => [n.kind, n.item]), [["warning", "skills"]], subagent_type);
  }
});

// --- Change 6: queue write helper + deploy mechanics ------------------------

test("queue-write-check: rowWritten finds an exact row, whitespace-normalised", () => {
  const file = "| 81 | done | x |\n| 82 |  in progress | y |";
  assert.equal(rowWritten(file, "| 82 | in progress | y |"), true);
  assert.equal(rowWritten(file, "| 83 | missing | z |"), false);
});

test("queue-write-check CLI: exits 0 when the row is present, 1 and names it when absent", () => {
  const script = join(repo, "hooks", "scripts", "queue-write-check.mjs");
  const dir = mkdtempSync(join(tmpdir(), "queue-write-check-"));
  const file = join(dir, "queue.md");
  writeFileSync(file, "| 1 | banked row | ok |\n");

  const present = spawnSync(process.execPath, [script, file, "| 1 | banked row | ok |"], { encoding: "utf8" });
  assert.equal(present.status, 0);

  const absent = spawnSync(process.execPath, [script, file, "| 2 | never written | ok |"], { encoding: "utf8" });
  assert.equal(absent.status, 1);
  assert.match(absent.stderr, /row not found/);
  assert.match(absent.stderr, /never written/);
});

}

// ======== queue-1921-law ========
{
// The 1.92.1 queue: `2026-09-22-spend-levers.md` rules 1-3 (operator: "spend is
// getting a bit high"; rule 4 — model choice per coordination session — is the
// operator's own call, not encoded).
//
// Rule 1: read-back only above `line`; the dispatch gate refuses a `line`
// brief that asks for one.
// Rule 2: the evidence return is the coverage ledger plus gate tails only;
// narrative, reproduction logs and per-frame readings go to the progress
// file, linked by path.
// Rule 3: the parent's reply to a read-back is one line — `go`, or one
// correction — never a restatement.
//

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");

// --- Rule 1: read-back only above line --------------------------------------

test("gate: checkLineNoReadBack is null for a line brief with no read-back ask", () => {
  assert.equal(checkLineNoReadBack("Size: line\nFix the guard on this file."), null);
});

test("gate: checkLineNoReadBack refuses a line brief instructing a ## Read-back return", () => {
  const verdict = checkLineNoReadBack("Size: line\nReturn `## Read-back` before any edit.");
  assert.equal(verdict.item, "line-readback");
});

test("gate: checkLineNoReadBack refuses a line brief instructing a next: thread (go?) stop", () => {
  const verdict = checkLineNoReadBack("Size: line\nStop with next: parent (go?) before editing.");
  assert.equal(verdict.item, "line-readback");
});

test("gate: checkLineNoReadBack does not fire on a component/system brief with a read-back ask", () => {
  assert.equal(checkLineNoReadBack("Size: component\nReturn `## Read-back` before any edit."), null);
});

test("gate: checkAgentDispatch warns on a full line-sized Agent dispatch that asks for a read-back (DISC-351 s5)", () => {
  const verdict = checkAgentDispatch({
    description: "cloud — engineer (sonnet): fix the guard",
    model: "sonnet",
    subagent_type: "engineer",
    prompt: "Size: line\nSkills: quality\nReturn `## Read-back` before any edit.",
  });
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.notes.map((n) => [n.kind, n.item]), [["warning", "line-readback"]]);
});

test("gate: checkAgentDispatch allows a line-sized dispatch with no read-back ask", () => {
  const verdict = checkAgentDispatch({
    description: "cloud — engineer (sonnet): fix the guard",
    model: "sonnet",
    subagent_type: "engineer",
    prompt: "Size: line\nSkills: quality\nFix the guard on this one file and commit.",
  });
  assert.equal(verdict.ok, true);
});

// --- Rule 5: thread-end.mjs is one deterministic parent call ------------------

test("thread-end: replaceRowById refuses a row absent from the project's queue", () => {
  assert.equal(replaceRowById("| PF-1 | x |\n", "PF-9", "| PF-9 | y |").ok, false);
});

test("thread-end: replaceRowById refuses a bare number — no unkeyed fallback", () => {
  assert.equal(replaceRowById("| PF-9 | x |\n", "9", "| 9 | z |").ok, false);
});

test("thread-end: row 9 in two projects — PF-9's write is neither falsely refused nor cross-written (backlog 166)", () => {
  const pf = "| PF-9 | portfolio row |\n";
  const result = replaceRowById(pf, "PF-9", "| PF-9 | portfolio row, replaced |");
  assert.equal(result.ok, true, result.reason);
  assert.equal(replaceRowById(pf, "PF-9", "| HB-9 | hoverboard row |").ok, false);
});

}

// ======== queue-1930-law ========
{
// The 1.93.0 queue: `2026-09-22-scripts-not-agents.md` — four mechanical
// lane shapes become deterministic plugin scripts (operator: "is there
// anything else we use agents for that could just be a script?" → "let's do
// it") plus the same-day mechanical-first addition (operator: "i have
// preference for … ways to do things that takes the need away from using ai
// … where we can go mechanical or use things like scripts that a
// preference").

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");

const SCRIPTS = ["release-build.mjs", "rulebook-sync.mjs", "ds-regen.mjs", "merge-after-review.mjs"];

// --- the four scripts exist, accept --dry-run, and carry a law test --------

for (const script of SCRIPTS) {
  test(`${script} exists under hooks/scripts/`, () => {
    assert.ok(existsSync(join(repo, "hooks", "scripts", script)), `hooks/scripts/${script} must exist`);
  });

  test(`${script} accepts --dry-run`, () => {
    const src = read(`hooks/scripts/${script}`);
    assert.match(src, /--dry-run/);
  });

  const testFile = script.replace(/\.mjs$/, ".test.mjs");
  test(`${script} has a companion law test (${testFile})`, () => {
    assert.ok(existsSync(join(repo, "hooks", "scripts", testFile)), `hooks/scripts/${testFile} must exist`);
  });

  test(`${testFile} exercises a scratch git repo, never a real remote`, () => {
    const src = read(`hooks/scripts/${testFile}`);
    assert.match(src, /git.*init/s, `${testFile} must set up a scratch git repo`);
    assert.doesNotMatch(src, /github\.com\/MrJarrad|\bgit@github\.com/, `${testFile} must never point at a real remote`);
  });
}

// --- thread-end.mjs's --then-merge/--then-build chain -------------------------

test("thread-end.mjs supports --then-merge chaining to merge-after-review.mjs", () => {
  const src = read("hooks/scripts/thread-end.mjs");
  assert.match(src, /then-merge/);
  assert.match(src, /merge-after-review\.mjs/);
});

test("thread-end.mjs's --then-merge chain also supports --then-build", () => {
  const src = read("hooks/scripts/thread-end.mjs");
  assert.match(src, /then-build/);
});

// --- CHANGED.txt / version -------------------------------------------------
// Converted on touch (1.93.2, gates-assert-mechanism-not-values-2026-09-19):
// pinning "top CHANGED entry is exactly 1.93.0" / "plugin.json is exactly
// 1.93.0" re-anchors on every later release — the same pinning-gate shape
// the other queue law tests avoid via "at or past". The mechanism asserted
// here is that CHANGED.txt carries a 1.93.0 entry naming scripts-not-agents
// and the mechanical-first principle somewhere in the file (not necessarily
// at the top), and that plugin.json's version is at or past 1.93.0.

test("the plugin.json version is at or past 1.93.0", () => {
  const pkg = JSON.parse(read(".claude-plugin/plugin.json"));
  const semver = /^\d+\.\d+\.\d+$/;
  assert.match(pkg.version, semver);
  const [major, minor] = pkg.version.split(".").map(Number);
  assert.ok(major > 1 || (major === 1 && minor >= 93), `${pkg.version} regressed before 1.93.0`);
});
}

// ======== queue-1950-law ========
{
// The 1.95.0 queue: `lanes-survive-interruption` (2026-09-25) — a portfolio
// lane's session ended mid-task and left ~295 uncommitted lines across six
// files, an untracked probe script, no commits, no progress file; the brief
// omitted `## Progress` though the lane was above line and nothing refused
// it. Plus the same-day `media-load-standard` ruling: media on screen is
// never blank or half-painted, made a standing skill with a mechanical probe.
//
// (1) `hooks/bin/agent-dispatch-gate.mjs` refuses a `Size: component`/
// `Size: system` dispatch whose prompt has no `## Progress` path.
// (2) `doer-rules.md` § You are the doer: a milestone is a progress line AND
// a local WIP commit (explicit paths, never `-A`/`-a`/stash) on the lane
// branch; the progress line names the WIP sha.
// (3) `routing`'s baton table + § Resume vs fresh: a stopped/interrupted
// lane is never resumed — parent reads the worktree diff + progress file,
// dispatches fresh, first step commits leftover WIP and re-verifies it.
// (4) new `media-loading` skill + `hooks/scripts/media-load-probe.mjs` (+lib)
// — every visible media element shows at least its still/poster from first
// paint through every motion; done-when is the probe's empty-visible-media
// count at 0, deployed build, Chromium+WebKit; pointers from design-craft
// (Law 11), quality, skills/merge-review/SKILL.md, dispatch-brief, routing.
// (5) `skills/routing/references/OPERATOR-REPLIES.md` + `vault-write`: a `## Needed from you`
// row is only what the operator can act on right now — a step still in
// flight ("wait for my next message", "once X is in") is status prose above
// the heading, never a queue row (operator: "needed from me shouldn't
// include things that aren't actually ready").
//

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");

// --- (1) dispatch gate: component/system briefs name a progress path -------

test("gate: checkComponentSystemProgress is null when a ## Progress path is present", () => {
  assert.equal(checkComponentSystemProgress("Size: component\n\n## Progress\n/vault/evidence/progress.md\n"), null);
});

test("gate: checkComponentSystemProgress refuses a component brief with no ## Progress heading", () => {
  const verdict = checkComponentSystemProgress("Size: component\nBuild the thing.");
  assert.equal(verdict.item, "progress-path");
});

test("gate: checkComponentSystemProgress refuses a system brief with no ## Progress heading", () => {
  assert.equal(checkComponentSystemProgress("Size: system\nBuild the thing.").item, "progress-path");
});

test("gate: checkComponentSystemProgress does not fire on a line brief", () => {
  assert.equal(checkComponentSystemProgress("Size: line\nFix the guard."), null);
});

test("gate: checkAgentDispatch gives a full component-sized Agent dispatch with no progress path one (DISC-351 s5)", () => {
  const verdict = checkAgentDispatch({
    description: "cloud — engineer (sonnet): rebind the nav",
    model: "sonnet",
    subagent_type: "engineer",
    prompt: "Size: component\nSkills: quality\nBuild the nav row.",
  });
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.notes.map((n) => [n.kind, n.item]), [["fixed", "progress-path"]]);
  assert.equal(checkComponentSystemProgress(verdict.input.prompt), null);
});

// --- (2) doer-rules: milestone = progress line + explicit-path WIP commit --

// --- (4) media-loading skill + probe ----------------------------------------

test("media-load-probe.mjs + its pure lib + both test files exist", () => {
  for (const rel of [
    "hooks/scripts/media-load-probe.mjs",
    "hooks/scripts/media-load-probe.test.mjs",
    "hooks/scripts/lib/media-load-lib.mjs",
    "hooks/scripts/lib/media-load-lib.test.mjs",
  ]) {
    assert.ok(existsSync(join(repo, rel)), `${rel} must exist`);
  }
});

test("media-load-probe.mjs drives both Chromium and WebKit", () => {
  const src = read("hooks/scripts/media-load-probe.mjs");
  assert.match(src, /chromium/);
  assert.match(src, /webkit/);
});

}

// ======== queue-1951-law ========
{
// The 1.95.1 queue: `2026-09-25-fix-asks-problem-solution.md` — operator: "something
// else i would find helpful when we're fixing things, is a really short simple
// explanation as to what was causing the problem and what fixed it (problem and
// solution). This could be included with the ready for review text in needed from me."
//
// Rule: when a **fix** is ready for the operator's look, its message carries a
// one-line **Problem:** (what caused it, plain words) and a one-line **Solution:**
// (what fixed it), below the Check list (2026-12-07-asks-lead-with-what-to-review); a new feature needs no Problem line.
//

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");

// --- CHANGED.txt + version bump ---------------------------------------------

// Fixed 1.96.0 (surfaced by that release's own version bump): this test
// originally pinned the exact string "1.95.1" — the pinning-gate shape every
// other queue law test avoids via "at or past" (named explicitly in the
// 1.93.2 CHANGED entry), so it broke on the very next release. Rewritten to
// the same "at or past" shape as the other version-match checks; the
// same-version agreement between the two files is still checked exactly.
test("plugin.json and marketplace.json agree, at or past 1.95.1", () => {
  const plugin = JSON.parse(read(".claude-plugin/plugin.json"));
  const marketplace = JSON.parse(read(".claude-plugin/marketplace.json"));
  const atOrPast1951 = (v) => {
    const [maj, min, patch] = v.split(".").map(Number);
    return maj > 1 || (maj === 1 && min > 95) || (maj === 1 && min === 95 && patch >= 1);
  };
  assert.ok(atOrPast1951(plugin.version), `plugin.json is at ${plugin.version}, want at or past 1.95.1`);
  assert.equal(plugin.version, marketplace.plugins[0].version, "plugin.json and marketplace.json must agree");
});
}

// ======== queue-1960-law ========
{
// The 1.96.0 queue: `2026-09-26-media-loading-method` — operator, once the
// holding-page media fixes landed and were approved ("gaps are gone and fade
// looks good"): "do we need to add the skill update to the list as well" →
// yes, now. The 1.95.0 `media-loading` skill is rewritten with the method
// that actually worked (holding-page rounds 5-18, grid-media-scroll, the
// media audit) — outcomes/patterns, not the earlier method-in-principle.
//
// (1) `skills/media-loading/SKILL.md` grows to 12 method items covering the
// production fixes: uncancellable entrance fade, video-poster-until-playing,
// fetchPriority-has-no-effect-on-video, warm-and-hold the unique pool,
// windowed-mount + flushSync, sizes-matches-the-real-slot, phone checks
// target mobile's own view. New `references/PATTERNS.md` (source citations)
// and `references/PROBE.md` (flag reference).
// (2) `hooks/scripts/media-load-probe.mjs` + `lib/media-load-lib.mjs`: the
// primary paint signal is real composited pixels, not `.complete`/DOM
// presence; a new column-gap scan catches a visible region with no covering
// DOM element at all; `--channel`/`--headed` (a real installed browser),
// `--duration`/`--settle` (a long realistic fling/drag session + settle
// dwell), `--reps` (every rep reported) are new flags; a headless/default
// run prints a floor-not-proof note.
//
// Fix round 1 (live-fixture review, same 1.96.0): the first cut of the paint
// signal drew each element into an offscreen canvas (`drawImage` +
// `getImageData`) and read that back — the element's own SOURCE bitmap, not
// what's composited, so it still read PASS behind an `overflow:hidden` clip,
// an opaque covering sibling, `visibility:hidden`, or `opacity:0`. Replaced
// with a per-frame `page.screenshot()`, decoded by a new dependency-free PNG
// decoder (`lib/png-lib.mjs`, Node's own `zlib` only), cropped per slot to
// its rect intersected with the viewport and every clipping ancestor, and
// classified against the page background plus any named
// `--placeholder-colors`. `drawImage` is fully removed from the file.
//

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (text) => text.replace(/\s+/g, " ");

// --- (2) probe + lib: pixel-paint primary signal, gap scan, new CLI flags --

test("media-load-lib.mjs: the screenshot-crop paint classification functions exist (fix round 1)", () => {
  const src = read("hooks/scripts/lib/media-load-lib.mjs");
  assert.match(src, /export function isRegionPainted/);
  assert.match(src, /export function regionPaintedFraction/);
  assert.match(src, /export function clippedVisibleRect/);
  assert.match(src, /export function isSlotPainted/);
  assert.match(src, /export function isVisibilityHidden/);
  assert.match(src, /export function parseCssColor/);
});

test("media-load-lib.mjs never carries the removed canvas-sampling paint functions", () => {
  const src = read("hooks/scripts/lib/media-load-lib.mjs");
  assert.doesNotMatch(src, /export function isPixelPainted/);
  assert.doesNotMatch(src, /export function isTransparentPaint/);
  assert.doesNotMatch(src, /export function isStuckOpacityZero/);
  assert.doesNotMatch(src, /export function isPaintedFromDomState/);
});

test("media-load-lib.mjs: the column-gap scan functions exist (fix round 2: per-column, not a cross-column horizontal-line merge — see PATTERNS.md)", () => {
  const src = read("hooks/scripts/lib/media-load-lib.mjs");
  assert.match(src, /export function groupRectsIntoColumns/);
  assert.match(src, /export function columnInternalGaps/);
  assert.match(src, /export function scanFrameForColumnGaps/);
  assert.match(src, /export function totalColumnGapsAcrossFrames/);
});

test("media-load-probe.mjs: paint signal is a decoded, cropped screenshot — never drawImage (fix round 1)", () => {
  const src = read("hooks/scripts/media-load-probe.mjs");
  assert.doesNotMatch(src, /drawImage/, "drawImage samples the SOURCE bitmap, not what's composited");
  assert.match(src, /decodePng/);
  assert.match(src, /cropRegionPixels/);
  assert.match(src, /clippedVisibleRect/);
});

test("media-load-probe.mjs: supports --channel (real installed browser), --headed, --duration, --settle, --reps", () => {
  const src = read("hooks/scripts/media-load-probe.mjs");
  assert.match(src, /channel/);
  assert.match(src, /headed/);
  assert.match(src, /driveFlingSession/);
  assert.match(src, /durationMs/);
  assert.match(src, /settleMs/);
  assert.match(src, /reps/);
});

test("media-load-probe.mjs: a headless/synthetic run prints a floor-not-proof note", () => {
  const src = read("hooks/scripts/media-load-probe.mjs");
  assert.match(src, /FLOOR, not proof/);
});

test("media-load-probe.mjs + libs all still carry their law-test pair", () => {
  for (const rel of [
    "hooks/scripts/media-load-probe.mjs",
    "hooks/scripts/media-load-probe.test.mjs",
    "hooks/scripts/lib/media-load-lib.mjs",
    "hooks/scripts/lib/media-load-lib.test.mjs",
    "hooks/scripts/lib/png-lib.mjs",
    "hooks/scripts/lib/png-lib.test.mjs",
  ]) {
    assert.ok(existsSync(join(repo, rel)), `${rel} must exist`);
  }
});

// --- Fix round 3 (review round 2): arrival window, motion-bound sliver, -----
// structure-edge bound, default fling session --------------------------------

test("media-load-lib.mjs: the round-3 cross-frame classifier replaces the round-2 single-frame aggregate — one implementation, not two", () => {
  const src = read("hooks/scripts/lib/media-load-lib.mjs");
  assert.match(src, /export function classifyEmptyAcrossFrames/);
  assert.match(src, /export function totalEmptyMediaAcrossFrames/);
  assert.match(src, /export const DEFAULT_ARRIVAL_WINDOW_MS/);
  assert.match(src, /export function isTrivialSliver/);
  assert.match(src, /export function mediaIdentity/);
  assert.doesNotMatch(src, /export function emptyVisibleMedia\b/, "superseded by classifyEmptyAcrossFrames — never two implementations of the same aggregate");
  assert.doesNotMatch(src, /export function countEmptyVisibleMedia\b/);
  assert.doesNotMatch(src, /export function totalEmptyVisibleMediaAcrossFrames\b/);
});

test("media-load-lib.mjs: the stddev rescue is now bounded by a real edge, not spread alone", () => {
  const src = read("hooks/scripts/lib/media-load-lib.mjs");
  assert.match(src, /export function regionMaxLumaJump/);
  assert.match(src, /export const MIN_STRUCTURE_EDGE_JUMP/);
  assert.match(src, /minStructureEdgeJump/);
});

test("media-load-probe.mjs: scroll/drag default to the realistic fling session; --paced is opt-in only", () => {
  const src = read("hooks/scripts/media-load-probe.mjs");
  assert.match(src, /export function resolveDriveMode/);
  assert.match(src, /export const DEFAULT_FLING_DURATION_MS/);
  assert.match(src, /--paced/);
  assert.match(src, /not proof of fast-motion behaviour/);
});

test("media-load-probe.mjs: supports --arrival-window-ms and --min-structure-edge", () => {
  const src = read("hooks/scripts/media-load-probe.mjs");
  assert.match(src, /arrival-window-ms/);
  assert.match(src, /min-structure-edge/);
});

test("the fixture proves both the gradient-skeleton and shimmer-sweep cases stay empty", () => {
  const html = read("hooks/scripts/lib/fixtures/media-load-probe-fixture.html");
  assert.match(html, /gradient skeleton/);
  assert.match(html, /shimmer sweep/);
});

// --- CHANGED.txt + version bump ---------------------------------------------

test("plugin.json and marketplace.json agree at or past 1.96.0", () => {
  const plugin = JSON.parse(read(".claude-plugin/plugin.json"));
  const marketplace = JSON.parse(read(".claude-plugin/marketplace.json"));
  const atOrPast = (v) => {
    const [maj, min, patch] = v.split(".").map(Number);
    return maj > 1 || (maj === 1 && min > 96) || (maj === 1 && min === 96 && patch >= 0);
  };
  assert.ok(atOrPast(plugin.version), `plugin.json is at ${plugin.version}, want at or past 1.96.0`);
  assert.equal(plugin.version, marketplace.plugins[0].version, "plugin.json and marketplace.json must agree");
});
}

// ======== queue-1970-law ========
{
// The 1.106.0 queue: `2026-10-03-codify` — operator (queue 340): "do all this now".
// Discipline items 6-10 of fleet/lessons/codify-candidates-2026-10-03.md:
// (6) motion is proven on painted frames, never computed style; (7) proof names
// the deployed preview or states the gap; (8) the painted script asserts on-screen
// order; (9) operator-queue row numbers are unique per table (named grandfather
// allowlist for the historic double-numbered struck rows); (10) phone-layout check,
// banked-ruling grep before an operator ask, one confirming question for a
// likely-typo word.
//

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);

const table = (section, ...nums) =>
  `## ${section}\n\n| # | Needed |\n| --- | --- |\n` + nums.map((n) => `| ${n} | row ${n} |`).join("\n") + "\n\n";

// Item 9 — queue lint
test("duplicateRowNumbers: a repeated number in one table is named", () => {
  const dups = duplicateRowNumbers(table("Portfolio", 5, 6, 6, 7));
  assert.deepEqual(dups, [{ section: "Portfolio", number: "6" }]);
});

test("duplicateRowNumbers: the same number in two different tables is not a duplicate", () => {
  assert.deepEqual(duplicateRowNumbers(table("A", 1, 2) + table("B", 1, 2)), []);
});

test("duplicateRowNumbers: a grandfathered historic duplicate passes, any other fails", () => {
  const [section, nums] = Object.entries(GRANDFATHERED)[0];
  const n = nums[0];
  assert.deepEqual(duplicateRowNumbers(table(section, n, n)), [], "allowlisted duplicate must pass");
  const fresh = Math.max(...Object.values(GRANDFATHERED).flat().map(Number)) + 1000;
  assert.deepEqual(duplicateRowNumbers(table(section, fresh, fresh)), [{ section, number: String(fresh) }]);
});

test("queue-write-check --lint: exit 0 clean, exit 1 naming the duplicate", () => {
  const script = join(repo, "hooks", "scripts", "queue-write-check.mjs");
  const dir = mkdtempSync(join(tmpdir(), "queue-lint-"));
  const ok = join(dir, "ok.md"), bad = join(dir, "bad.md");
  writeFileSync(ok, table("P", 1, 2));
  writeFileSync(bad, table("P", 1, 1));
  assert.equal(spawnSync("node", [script, "--lint", ok]).status, 0);
  const r = spawnSync("node", [script, "--lint", bad], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /duplicate row number 1 in "P"/);
});

test("thread-end runs the queue lint after the row write; vault-write names it", () => {
  assert.match(read("hooks/scripts/thread-end.mjs"), /--lint/);
  assert.match(read("skills/vault-write/SKILL.md"), /queue-write-check\.mjs --lint/);
});

// Items 6-8 — motion proof

// Item 10

}
