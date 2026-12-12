// s79 (operator, doc comment 2026-11-12): the cloud container loaded plugin 1.181.0 while main was 1.198.0, so newer rules never loaded.
// plugin-freshness.mjs is self-contained (no repo imports) so the vault's own .claude/settings.json can run it when a stale cache loads no plugin hooks.
// Run: node --test hooks/bin/plugin-freshness.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const hook = fileURLToPath(new URL("./plugin-freshness.mjs", import.meta.url));

function env(loaded, latest) {
  const dir = mkdtempSync(join(tmpdir(), "pf-"));
  const root = join(dir, "plugin", ".claude-plugin");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "plugin.json"), JSON.stringify({ name: "discipline", version: loaded }));
  mkdirSync(join(dir, "home"), { recursive: true });
  /* a dead release URL: no test reaches GitHub; tests that need a release server set their own */
  return { dir, env: { ...process.env, HOME: join(dir, "home"), CLAUDE_PLUGIN_ROOT: join(dir, "plugin"), DISCIPLINE_LATEST_VERSION: latest, DISCIPLINE_LATEST_URL: "http://127.0.0.1:1/MrJarrad/discipline/main/.claude-plugin/plugin.json" } };
}
const start = (e) => spawnSync(process.execPath, [hook, "start"], { input: JSON.stringify({ session_id: "s" }), env: e.env, encoding: "utf8" });

test("session start with a loaded plugin older than the newest release warns loudly and names the exact commands", () => {
  const e = env("1.181.0", "1.198.0");
  const r = start(e);
  assert.equal(r.status, 0, r.stderr);
  const ctx = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.match(ctx, /1\.181\.0/); assert.match(ctx, /1\.198\.0/);
  assert.match(ctx, /claude plugin update discipline@discipline/);
  assert.doesNotMatch(ctx, /reload-plugins/); /* DISC-342: the app has no /reload-plugins */
  assert.doesNotMatch(ctx, /next fresh session/); /* DISC-457: deferring to a fresh session is what a coordinator repeated instead of catching up */
});

test("any mode other than start prints nothing, so a stale Stop entry elsewhere does no harm", () => {
  const e = env("1.181.0", "1.198.0");
  const r = spawnSync(process.execPath, [hook, "stop"], { input: JSON.stringify({ session_id: "s" }), env: e.env, encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "");
});

test("session start with the plugin current prints nothing and leaves no stale marker", () => {
  const e = env("1.198.0", "1.198.0");
  const r = start(e);
  assert.equal(r.stdout, "");
  assert.equal(existsSync(join(e.env.HOME, ".claude", "plugin-stale.json")), false);
});

test("when the release cannot be read, nothing is claimed", () => {
  const e = env("1.181.0", "");
  e.env.DISCIPLINE_LATEST_VERSION = "";
  e.env.DISCIPLINE_LATEST_URL = "http://127.0.0.1:1/none";
  const r = start(e);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "");
});

// Review round 1 AMBER 2: the on-disk marketplace clone can be as stale as the cache (the s79 case), so the network is asked first.
test("the network release wins over a marketplace clone as stale as the cache; offline falls back to the clone", async () => {
  const e = env("1.181.0", "");
  e.env.DISCIPLINE_LATEST_VERSION = "";
  const clone = join(e.env.HOME, ".claude", "plugins", "marketplaces", "discipline", ".claude-plugin");
  mkdirSync(clone, { recursive: true });
  writeFileSync(join(clone, "plugin.json"), JSON.stringify({ version: "1.181.0" }));
  const srv = createServer((_, res) => res.end(JSON.stringify({ version: "1.198.0" })));
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const run = (url) => new Promise((resolve) => {
    const c = spawn(process.execPath, [hook, "start"], { env: { ...e.env, DISCIPLINE_LATEST_URL: url } });
    let out = ""; c.stdout.on("data", (d) => (out += d)); c.stdin.end(JSON.stringify({ session_id: "s" })); c.on("close", () => resolve(out));
  });
  try {
    assert.match(await run(`http://127.0.0.1:${srv.address().port}/plugin.json`), /1\.198\.0/);
    assert.equal(await run("http://127.0.0.1:1/none"), "", "offline: the clone says 1.181.0 = loaded, so silent");
  } finally { srv.close(); }
});

// Run from the vault's own .claude/settings.json there is no CLAUDE_PLUGIN_ROOT: the loaded plugin is the one in installed_plugins.json.
test("outside the plugin's hooks (no CLAUDE_PLUGIN_ROOT) the loaded version comes from installed_plugins.json", () => {
  const e = env("1.198.0", "1.199.0");
  delete e.env.CLAUDE_PLUGIN_ROOT;
  mkdirSync(join(e.env.HOME, ".claude", "plugins"), { recursive: true });
  writeFileSync(join(e.env.HOME, ".claude", "plugins", "installed_plugins.json"), JSON.stringify({ plugins: { "discipline@discipline": [{ version: "1.181.0" }] } }));
  const r = start(e);
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /1\.181\.0 is loaded but 1\.199\.0 is released/);
});

// DISC-298 (s81): the Default environment's setup script runs `plugin update`, but it ran once when the container image was
// built and is restored, not rerun, so the loaded plugin is as old as the image. The warning must say so, with the dated proof.
import { utimesSync } from "node:fs";
function withSetupOutput(e, daysOld) {
  const d = join(e.dir, "home", ".claude", "environment-manager");
  mkdirSync(d, { recursive: true });
  const f = join(d, "setup-script-output");
  writeFileSync(f, "discipline is already at the latest version (1.184.0).\n");
  const t = new Date(Date.now() - daysOld * 864e5);
  utimesSync(f, t, t);
  return t.toISOString().slice(0, 10);
}
test("DISC-298: when the setup script's output is older than a day, the stale warning names the cached image, its date, and the environment fix", () => {
  const e = env("1.184.0", "1.199.0");
  const date = withSetupOutput(e, 4);
  const ctx = JSON.parse(start(e).stdout).hookSpecificOutput.additionalContext;
  assert.ok(ctx.includes(date), "the date the setup script last ran");
  assert.match(ctx, /cached (container )?image/i);
  assert.match(ctx, /setup-script refresh line/i);
});
test("DISC-298: a setup script that ran today adds no image note (the cause is elsewhere)", () => {
  const e = env("1.184.0", "1.199.0");
  withSetupOutput(e, 0);
  const ctx = JSON.parse(start(e).stdout).hookSpecificOutput.additionalContext;
  assert.doesNotMatch(ctx, /cached/i);
});
test("DISC-298: no setup-script output file (a local machine) adds no image note", () => {
  const e = env("1.184.0", "1.199.0");
  assert.doesNotMatch(JSON.parse(start(e).stdout).hookSpecificOutput.additionalContext, /cached/i);
});

// DISC-299 (s81): a stale session's loaded style is old, so a vault ruling that disagrees with it wins.
test("DISC-299: the stale warning says vault rulings win over the loaded output style", () => {
  const ctx = JSON.parse(start(env("1.184.0", "1.199.0")).stdout).hookSpecificOutput.additionalContext;
  assert.match(ctx, /vault rulings win over the loaded (output )?style/i);
});

// Self-heal (operator 2026-11-29: "we can't force coordinators to load the most up to date versions of the plugin"): a stale session
// gets the release put on disk by the hook and the delta injected, so it acts on the new rules without a restart.
import { chmodSync, readFileSync } from "node:fs";
const CHANGED = (vs) => vs.map((v) => `${v} — entry for ${v} (DISC-${v.replace(/\./g, "")}):\n(A) first line of ${v}.\n(B) second line of ${v}.\nTests: pass.\nencoded: ${v}`).join("\n\n") + "\n";
const cacheOf = (e, v) => join(e.env.HOME, ".claude", "plugins", "cache", "discipline", "discipline", v);
function release(e, v, versions) {
  const d = cacheOf(e, v);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "CHANGED.txt"), CHANGED(versions));
}
/* A fake `claude` on PATH: logs each call; `plugin update` lands SHIM_RELEASE on disk like the real one; exits SHIM_EXIT. */
function shim(e, { latest, versions, exit = 0, sleep = 0, recurse = false } = {}) {
  const bin = join(e.dir, "bin");
  mkdirSync(bin, { recursive: true });
  const log = join(e.dir, "claude-calls.log");
  const d = cacheOf(e, latest || "0");
  writeFileSync(join(bin, "claude"), `#!${process.execPath}
const fs = require("node:fs"), cp = require("node:child_process");
fs.appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(" ") + " guard=" + (process.env.DISCIPLINE_FRESHNESS_UPDATING || "") + "\\n");
if (${sleep}) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${sleep});
if (${recurse}) cp.spawnSync(process.execPath, [${JSON.stringify(hook)}, "start"], { input: "{}", env: process.env });
if (${exit} === 0) { fs.mkdirSync(${JSON.stringify(d)}, { recursive: true }); fs.writeFileSync(${JSON.stringify(join(d, "CHANGED.txt"))}, ${JSON.stringify(CHANGED(versions || []))}); }
process.exit(${exit});
`);
  chmodSync(join(bin, "claude"), 0o755);
  e.env.PATH = `${bin}:${process.env.PATH}`;
  return () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
}
const ctxOf = (r) => JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
const ALL = ["1.215.0", "1.214.0", "1.213.0", "1.212.0", "1.211.0", "1.210.0", "1.209.0"];

test("self-heal: stale and the newest release absent from disk -> runs the update once and injects the delta of the versions after the loaded one, newest first, nothing older", () => {
  const e = env("1.211.0", "1.215.0");
  const calls = shim(e, { latest: "1.215.0", versions: ALL });
  const r = start(e);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(calls().map((c) => c.split(" guard")[0]), ["plugin update discipline@discipline"]);
  const ctx = ctxOf(r), path = cacheOf(e, "1.215.0");
  assert.match(ctx, /1\.211\.0 is loaded but 1\.215\.0 is released/);
  assert.ok(ctx.includes(`${path}/doer-rules.md`) && ctx.includes(`${path}/skills/routing/references/HARD-RULES.md`));
  assert.match(ctx, /newer (files|text) win/i);
  assert.match(ctx, /no restart/i);
  for (const v of ["1.215.0", "1.214.0", "1.213.0", "1.212.0"]) assert.ok(ctx.includes(`entry for ${v}`), v);
  for (const v of ["1.211.0", "1.210.0"]) assert.ok(!ctx.includes(`entry for ${v}`), `${v} is not newer than the loaded one`);
  assert.ok(ctx.indexOf("entry for 1.215.0") < ctx.indexOf("entry for 1.214.0"), "newest first");
  assert.ok(ctx.includes(`full text: ${path}/CHANGED.txt`));
  assert.doesNotMatch(ctx, /Tests: pass/, "each entry is trimmed to its first lines");
});

test("self-heal: the injected delta is capped near 3500 characters however many versions are missed", () => {
  const e = env("1.181.0", "1.215.0");
  const many = Array.from({ length: 34 }, (_, i) => `1.${215 - i}.0`);
  shim(e, { latest: "1.215.0", versions: many });
  const ctx = ctxOf(start(e));
  assert.ok(ctx.length < 5200, `context length ${ctx.length}`);
  assert.ok(ctx.includes("entry for 1.215.0"));
  assert.match(ctx, /full text:/);
});

test("self-heal: stale but the newest release already on disk -> no update run, delta still injected once, later wakes get the short line with the path", () => {
  const e = env("1.211.0", "1.215.0");
  const calls = shim(e, { latest: "1.215.0", versions: ALL });
  release(e, "1.215.0", ALL);
  const first = ctxOf(start(e));
  assert.deepEqual(calls(), []);
  assert.ok(first.includes("entry for 1.214.0"));
  const later = ctxOf(start(e));
  assert.ok(!later.includes("entry for 1.214.0"), "the full delta is injected once per latest version");
  assert.ok(later.includes(`${cacheOf(e, "1.215.0")}/doer-rules.md`), "the short line still names the path (compaction safe)");
  assert.match(later, /1\.211\.0 is loaded but 1\.215\.0 is released/);
});

test("self-heal: a newer release after the delta was injected injects its own delta again", () => {
  const e = env("1.211.0", "1.215.0");
  release(e, "1.215.0", ALL);
  start(e);
  e.env.DISCIPLINE_LATEST_VERSION = "1.216.0";
  release(e, "1.216.0", ["1.216.0", ...ALL]);
  assert.ok(ctxOf(start(e)).includes("entry for 1.216.0"));
});

test("self-heal: current -> silent, no update run", () => {
  const e = env("1.215.0", "1.215.0");
  const calls = shim(e, { latest: "1.215.0", versions: ALL });
  const r = start(e);
  assert.equal(r.stdout, "");
  assert.deepEqual(calls(), []);
});

test("self-heal: the update fails -> still the stale line with the fix command, and one attempt only per latest version", () => {
  const e = env("1.211.0", "1.215.0");
  const calls = shim(e, { latest: "1.215.0", versions: ALL, exit: 1 });
  const ctx = ctxOf(start(e));
  assert.match(ctx, /1\.211\.0 is loaded but 1\.215\.0 is released/);
  assert.match(ctx, /claude plugin update discipline@discipline/);
  assert.doesNotMatch(ctx, /next fresh session/);
  assert.match(ctx, /not readable in this session/);
  ctxOf(start(e));
  assert.equal(calls().length, 1, "no retry for the same latest version within 30 minutes");
  e.env.DISCIPLINE_NOW_MS = String(Date.now() + 31 * 60000);
  ctxOf(start(e));
  assert.equal(calls().length, 2, "one retry after 30 minutes while the dir is still absent");
  e.env.DISCIPLINE_NOW_MS = String(Date.now() + 120 * 60000);
  ctxOf(start(e));
  assert.equal(calls().length, 2, "never a third attempt for the same latest version");
});

test("self-heal: versions compare numerically and entries are injected newest first whatever the file order; the count wording is pinned", () => {
  const e = env("1.9.0", "1.10.0");
  release(e, "1.10.0", ["1.9.0", "1.9.5", "1.10.0"]);
  const ctx = ctxOf(start(e));
  assert.ok(ctx.includes("entry for 1.10.0") && ctx.includes("entry for 1.9.5"));
  assert.ok(!ctx.includes("entry for 1.9.0"), "1.9.0 is the loaded version, not newer");
  assert.ok(ctx.indexOf("entry for 1.10.0") < ctx.indexOf("entry for 1.9.5"));
  assert.match(ctx, /What changed since 1\.9\.0 \(2 of 2 release notes, newest first;/);
});

test("self-heal: when the cap drops entries the count says how many of how many were shown", () => {
  const e = env("1.181.0", "1.215.0");
  release(e, "1.215.0", Array.from({ length: 34 }, (_, i) => `1.${215 - i}.0`));
  assert.match(ctxOf(start(e)), /\((\d+) of 34 release notes, newest first;/);
});

test("self-heal: an update that hangs is killed at the timeout and the stale line still prints", () => {
  const e = env("1.211.0", "1.215.0");
  e.env.DISCIPLINE_UPDATE_TIMEOUT_MS = "300";
  shim(e, { latest: "1.215.0", versions: ALL, sleep: 5000 });
  const t = Date.now();
  const r = start(e);
  assert.ok(Date.now() - t < 4000, "returned near the timeout, not after the sleep");
  assert.match(ctxOf(r), /claude plugin update discipline@discipline/);
});

test("self-heal: an update that triggers its own SessionStart does not recurse (guard env var), and the child is told", () => {
  const e = env("1.211.0", "1.215.0");
  const calls = shim(e, { latest: "1.215.0", versions: ALL, recurse: true });
  start(e);
  assert.equal(calls().length, 1);
  assert.match(calls()[0], /guard=1/);
  const g = env("1.211.0", "1.215.0");
  g.env.DISCIPLINE_FRESHNESS_UPDATING = "1";
  const c2 = shim(g, { latest: "1.215.0", versions: ALL });
  assert.match(ctxOf(start(g)), /1\.215\.0 is released/);
  assert.deepEqual(c2(), []);
});

test("self-heal: no claude binary on PATH -> silent about it, the stale line prints", () => {
  const e = env("1.211.0", "1.215.0");
  e.env.PATH = join(e.dir, "empty");
  assert.match(ctxOf(start(e)), /claude plugin update discipline@discipline/);
});

test("self-heal: hooks.json gives the SessionStart freshness hook a timeout longer than the update's", () => {
  const h = JSON.parse(readFileSync(fileURLToPath(new URL("../hooks.json", import.meta.url)), "utf8")).hooks.SessionStart;
  const fresh = h.flatMap((g) => g.hooks).find((x) => x.command.includes("plugin-freshness.mjs start"));
  assert.ok(fresh.timeout >= 60, `timeout ${fresh.timeout}s must exceed the 40 s update plus the 4 s fetch`);
});

// Wake (operator 2026-12-03): a coordinator is one long session; the check must repeat on every wake, not only at SessionStart.
const wakeRun = (e, extra = {}) => spawnSync(process.execPath, [hook, "wake"], { input: JSON.stringify({ session_id: "s" }), env: { ...e.env, ...extra }, encoding: "utf8" });
test("wake: a session that fell behind after it started is told on its next wake, under the UserPromptSubmit event", () => {
  const e = env("1.231.0", "1.233.0");
  const out = JSON.parse(wakeRun(e).stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, "UserPromptSubmit");
  assert.match(out.additionalContext, /1\.231\.0 is loaded but 1\.233\.0 is released/);
});
test("wake: current prints nothing, and a recent check is reused for 10 minutes without asking the network again", () => {
  const cur = env("1.233.0", "1.233.0");
  assert.equal(wakeRun(cur).stdout, "");
  const e = env("1.231.0", "1.233.0");
  wakeRun(e);
  const again = wakeRun(e, { DISCIPLINE_LATEST_VERSION: "", DISCIPLINE_LATEST_URL: "http://127.0.0.1:1/none" });
  assert.match(JSON.parse(again.stdout).hookSpecificOutput.additionalContext, /1\.233\.0 is released/, "cached latest, no fetch");
});
test("wake: a newer release than the cached one is picked up once the 10 minutes pass", () => {
  const e = env("1.231.0", "1.232.0");
  wakeRun(e);
  const later = wakeRun(e, { DISCIPLINE_LATEST_VERSION: "1.233.0", DISCIPLINE_NOW_MS: String(Date.now() + 11 * 6e4) });
  assert.match(JSON.parse(later.stdout).hookSpecificOutput.additionalContext, /1\.233\.0 is released/);
});
test("wake: hooks.json runs the check on every UserPromptSubmit", () => {
  const j = JSON.parse(readFileSync(fileURLToPath(new URL("../hooks.json", import.meta.url)), "utf8"));
  assert.match(JSON.stringify(j.hooks.UserPromptSubmit), /plugin-freshness\.mjs\\?"? wake/);
});

// Review round 1: current is the normal state, so the 10-minute throttle must hold then too (one fetch per 10 minutes, not per prompt).
test("wake: while current, a second wake inside 10 minutes does not fetch again", async () => {
  const e = env("1.233.0", "");
  e.env.DISCIPLINE_LATEST_VERSION = "";
  let hits = 0;
  const srv = createServer((_, res) => { hits++; res.end(JSON.stringify({ version: "1.233.0" })); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const run = () => new Promise((resolve) => { const c = spawn(process.execPath, [hook, "wake"], { env: { ...e.env, DISCIPLINE_LATEST_URL: `http://127.0.0.1:${srv.address().port}/p.json` } }); c.stdin.end("{}"); c.on("close", resolve); });
  try { await run(); await run(); await run(); assert.equal(hits, 1); } finally { srv.close(); }
});
// Review round 1: outside the plugin, installed_plugins.json changes under a running session when a wake updates it; the session's own loaded version stays.
test("wake: outside the plugin a session keeps the version it started with after the install file moves on", () => {
  const e = env("1.231.0", "1.233.0");
  delete e.env.CLAUDE_PLUGIN_ROOT;
  const f = join(e.env.HOME, ".claude", "plugins", "installed_plugins.json");
  mkdirSync(join(e.env.HOME, ".claude", "plugins"), { recursive: true });
  writeFileSync(f, JSON.stringify({ plugins: { "discipline@discipline": [{ version: "1.231.0" }] } }));
  const w = () => spawnSync(process.execPath, [hook, "wake"], { input: JSON.stringify({ session_id: "sess-a" }), env: { ...e.env, DISCIPLINE_NOW_MS: String(Date.now() + (w.n++) * 11 * 6e4) }, encoding: "utf8" });
  w.n = 0;
  assert.match(w().stdout, /1\.231\.0 is loaded/);
  writeFileSync(f, JSON.stringify({ plugins: { "discipline@discipline": [{ version: "1.233.0" }] } }));
  assert.match(w().stdout, /1\.231\.0 is loaded but 1\.233\.0/, "still the session's own version");
});

// DISC-457 (operator 6 Dec: "i'm not sure that the coordinators are getting the updates as we thought"). A cloud coordinator gets
// Discipline through the account plugin sync (~/.claude/plugins/synced/<org>_<user>/discipline~gN), never a marketplace install:
// no installed_plugins.json, no marketplace, so `claude plugin update` cannot run there. Two failures seen on 6 Dec:
//  (1) the sync swaps the plugin directory under a running coordinator when its worker restarts, so CLAUDE_PLUGIN_ROOT reads the new
//      version, the check calls it current and stays silent, and the coordinator keeps acting on the skill text it read before;
//  (2) where the swap has not happened, the update fails, and the line told it "the next fresh session picks it up", which it repeated.
const synced = (e, v, versions, n = 1) => {
  const d = join(e.env.HOME, ".claude", "plugins", "synced", "org_user", `discipline~g${n}`);
  mkdirSync(join(d, ".claude-plugin"), { recursive: true });
  writeFileSync(join(d, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "discipline", version: v }));
  if (versions) writeFileSync(join(d, "CHANGED.txt"), CHANGED(versions));
  return d;
};
const wakeAt = (e, sid, mins, extra = {}) => spawnSync(process.execPath, [hook, "wake"], { input: JSON.stringify({ session_id: sid }), env: { ...e.env, DISCIPLINE_NOW_MS: String(Date.now() + mins * 6e4), ...extra }, encoding: "utf8" });

test("DISC-457: a plugin swapped under a running session (account sync on a worker restart) is announced once, with what changed", () => {
  const e = env("1.236.0", "1.236.0");
  const old = synced(e, "1.236.0", ["1.236.0"], 1);
  e.env.CLAUDE_PLUGIN_ROOT = old;
  assert.equal(wakeAt(e, "coord", 0).stdout, "", "current at start: silent");
  const next = synced(e, "1.237.0", ["1.237.0", "1.236.0"], 2);
  const r = wakeAt(e, "coord", 11, { CLAUDE_PLUGIN_ROOT: next, DISCIPLINE_LATEST_VERSION: "1.237.0" });
  const ctx = ctxOf(r);
  assert.match(ctx, /1\.236\.0/); assert.match(ctx, /1\.237\.0/);
  assert.ok(ctx.includes("entry for 1.237.0") && !ctx.includes("entry for 1.236.0"), "the delta since what this conversation knew");
  assert.ok(ctx.includes(`${next}/skills/routing/references/HARD-RULES.md`), "names the new rules on disk");
  assert.match(ctx, /Skill tool/, "says to load skills again: text read earlier in the conversation is the old release");
  assert.equal(wakeAt(e, "coord", 22, { CLAUDE_PLUGIN_ROOT: next, DISCIPLINE_LATEST_VERSION: "1.237.0" }).stdout, "", "told once; the process is current, so silent after");
  assert.equal(wakeAt(e, "other", 23, { CLAUDE_PLUGIN_ROOT: next, DISCIPLINE_LATEST_VERSION: "1.237.0" }).stdout, "", "a session that started on 1.237.0 has nothing to catch up");
});

test("DISC-457: a synced plugin behind the release with no way to update reads the release from GitHub and never defers to a fresh session", async () => {
  const e = env("1.236.0", "");
  e.env.DISCIPLINE_LATEST_VERSION = "";
  e.env.CLAUDE_PLUGIN_ROOT = synced(e, "1.236.0", ["1.236.0"]);
  shim(e, { exit: 1 });
  const srv = createServer((req, res) => res.end(req.url.endsWith("plugin.json") ? JSON.stringify({ version: "1.237.0" }) : req.url.endsWith("CHANGED.txt") ? CHANGED(["1.237.0", "1.236.0"]) : ""));
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}/MrJarrad/discipline/main`;
  const run = () => new Promise((resolve) => { const c = spawn(process.execPath, [hook, "wake"], { env: { ...e.env, DISCIPLINE_LATEST_URL: `${base}/.claude-plugin/plugin.json` } }); let o = ""; c.stdout.on("data", (d) => (o += d)); c.stdin.end(JSON.stringify({ session_id: "coord" })); c.on("close", () => resolve(o)); });
  try {
    const ctx = JSON.parse(await run()).hookSpecificOutput.additionalContext;
    assert.match(ctx, /1\.236\.0 is loaded but 1\.237\.0 is released/);
    assert.ok(ctx.includes(`${base}/skills/routing/references/HARD-RULES.md`) && ctx.includes(`${base}/doer-rules.md`), "names the release's rules where they can be read");
    assert.ok(ctx.includes("entry for 1.237.0"), "the delta, fetched with the release");
    assert.doesNotMatch(ctx, /next fresh session|keeps the loaded rules/i);
  } finally { srv.close(); }
});

test("DISC-457: a newer synced copy already on disk is used before any update or download", () => {
  const e = env("1.236.0", "1.237.0");
  e.env.CLAUDE_PLUGIN_ROOT = synced(e, "1.236.0", ["1.236.0"], 1);
  const next = synced(e, "1.237.0", ["1.237.0", "1.236.0"], 2);
  const calls = shim(e, { exit: 1 });
  const ctx = ctxOf(wakeAt(e, "coord", 0));
  assert.ok(ctx.includes(`${next}/doer-rules.md`));
  assert.deepEqual(calls(), []);
});

// Review round 1 (#325) red: the vault runs an older copy of this hook that reads plugin-loaded-by-session.json as version strings.
test("DISC-457: the session record file the vault's older copy reads keeps plain version strings", () => {
  const e = env("1.236.0", "1.237.0");
  delete e.env.CLAUDE_PLUGIN_ROOT;
  mkdirSync(join(e.env.HOME, ".claude", "plugins"), { recursive: true });
  writeFileSync(join(e.env.HOME, ".claude", "plugins", "installed_plugins.json"), JSON.stringify({ plugins: { "discipline@discipline": [{ version: "1.236.0" }] } }));
  release(e, "1.237.0", ["1.237.0"]);
  wakeAt(e, "coord", 0);
  const j = JSON.parse(readFileSync(join(e.env.HOME, ".claude", "plugin-loaded-by-session.json"), "utf8"));
  assert.equal(j.coord, "1.236.0");
});

// Review round 1 (#325) amber: a release that cannot be reached is tried at most every 10 minutes, not on every prompt.
test("DISC-457: an unreachable release is not fetched again on every wake", async () => {
  const e = env("1.236.0", "1.237.0");
  shim(e, { exit: 1 });
  let hits = 0;
  const srv = createServer((_, res) => { hits++; res.statusCode = 404; res.end(""); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}/MrJarrad/discipline/main/.claude-plugin/plugin.json`;
  const run = (mins) => new Promise((resolve) => { const c = spawn(process.execPath, [hook, "wake"], { env: { ...e.env, DISCIPLINE_LATEST_URL: url, DISCIPLINE_NOW_MS: String(Date.now() + mins * 6e4) } }); let o = ""; c.stdout.on("data", (d) => (o += d)); c.stdin.end(JSON.stringify({ session_id: "coord" })); c.on("close", () => resolve(o)); });
  try {
    assert.match(await run(0), /not readable in this session/);
    assert.match(await run(1), /1\.237\.0 is released/, "the short line still prints");
    assert.equal(hits, 1, "one try inside 10 minutes");
    await run(11);
    assert.equal(hits, 2, "tried again after 10 minutes");
  } finally { srv.close(); }
});

// DISC-459 (operator 6 Dec, a screenshot at 13:24 after 1.238.0 shipped: the Portfolio coordinator still said "I have 1.237.0 loaded
// ... I'll pick it up the next time I'm restarted"). The sync put 1.238.0 under it within a minute, but the 1.238.0 hook met the
// conversation with no record (the 1.237.0 hook never wrote one), took the loaded version as where the conversation began, and said
// nothing. A conversation that began before the loaded plugin's files arrived reads its own transcript for the version it last knew.
const AGO = new Date(Date.now() - 36e5).toISOString(), LATER = new Date(Date.now() + 36e5).toISOString();
const transcript = (e, lines, ts = AGO) => {
  const p = join(e.dir, `t-${Math.random().toString(36).slice(2)}.jsonl`);
  writeFileSync(p, lines.map((l) => JSON.stringify({ timestamp: ts, ...l })).join("\n") + "\n");
  return p;
};
const said = (text) => ({ type: "attachment", attachment: { type: "hook_additional_context", content: [text] } });
const asked = { type: "user", message: { role: "user", content: "a wake" } };
const answered = { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "done" }] } };
const skillFrom = (path) => ({ type: "user", isMeta: true, message: { role: "user", content: [{ type: "text", text: `Base directory for this skill: ${path}\n\n# routing` }] } });
const toolOut = (text) => ({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: text }] } });
const wakeWith = (e, sid, tp, mins = 0, extra = {}) => spawnSync(process.execPath, [hook, "wake"], { input: JSON.stringify({ session_id: sid, transcript_path: tp }), env: { ...e.env, DISCIPLINE_NOW_MS: String(Date.now() + mins * 6e4), ...extra }, encoding: "utf8" });

test("DISC-459: a conversation an older hook ran in (no record) is told once that the plugin changed under it, from the version its hook last named", () => {
  const e = env("1.238.0", "1.238.0");
  e.env.CLAUDE_PLUGIN_ROOT = synced(e, "1.238.0", ["1.238.0", "1.237.0"]);
  const tp = transcript(e, [asked, said("PLUGIN STALE: discipline 1.237.0 is loaded but 1.238.0 is released ... the next fresh session picks up 1.238.0."), answered, asked]);
  const ctx = ctxOf(wakeWith(e, "coord", tp));
  assert.match(ctx, /began on discipline 1\.237\.0 and 1\.238\.0 is now loaded/);
  assert.ok(ctx.includes("entry for 1.238.0") && !ctx.includes("entry for 1.237.0"), "what changed since the version it knew");
  assert.match(ctx, /Skill tool/);
  assert.equal(wakeWith(e, "coord", tp, 1).stdout, "", "told once");
});

test("DISC-459: a record left by the 1.238.0 hook that never told anything is read the same way, once", () => {
  const e = env("1.238.1", "1.238.1");
  e.env.CLAUDE_PLUGIN_ROOT = synced(e, "1.238.1", ["1.238.1", "1.238.0", "1.237.0"]);
  mkdirSync(join(e.env.HOME, ".claude"), { recursive: true });
  writeFileSync(join(e.env.HOME, ".claude", "plugin-told-by-session.json"), JSON.stringify({ coord: { told: "1.238.0" } }));
  const tp = transcript(e, [asked, said("PLUGIN STALE: discipline 1.237.0 is loaded but 1.238.0 is released."), answered]);
  const ctx = ctxOf(wakeWith(e, "coord", tp));
  assert.match(ctx, /began on discipline 1\.237\.0 and 1\.238\.1 is now loaded/);
  assert.ok(ctx.includes("entry for 1.238.0") && ctx.includes("entry for 1.238.1"));
  assert.equal(wakeWith(e, "coord", tp, 1).stdout, "");
});

test("DISC-459: a skill read from a versioned cache path names the version too, and the latest named wins", () => {
  const e = env("1.238.0", "1.238.0");
  e.env.CLAUDE_PLUGIN_ROOT = synced(e, "1.238.0", ["1.238.0", "1.237.0", "1.236.0"]);
  const tp = transcript(e, [asked, said("PLUGIN STALE: discipline 1.236.0 is loaded but 1.237.0 is released."), answered,
    skillFrom("/root/.claude/plugins/cache/discipline/discipline/1.237.0/skills/routing"), answered]);
  assert.match(ctxOf(wakeWith(e, "coord", tp)), /began on discipline 1\.237\.0 and 1\.238\.0/);
});

test("DISC-459: tool output quoting a version is never read as what the conversation knew", () => {
  const e = env("1.238.0", "1.238.0");
  e.env.CLAUDE_PLUGIN_ROOT = synced(e, "1.238.0", ["1.238.0", "1.237.0"]);
  const tp = transcript(e, [asked, said("PLUGIN STALE: discipline 1.237.0 is loaded but 1.238.0 is released."), answered,
    toolOut("grep: ... discipline 1.230.0 is loaded ... 1.231.0 is now loaded ... /discipline/1.229.0/skills/x"), answered]);
  assert.match(ctxOf(wakeWith(e, "coord", tp)), /began on discipline 1\.237\.0 and/);
});

test("DISC-459: a conversation that began before the plugin arrived and names no version is told once, without a guessed version", () => {
  const e = env("1.238.0", "1.238.0");
  e.env.CLAUDE_PLUGIN_ROOT = synced(e, "1.238.0", ["1.238.0"]);
  const ctx = ctxOf(wakeWith(e, "coord", transcript(e, [asked, answered, asked])));
  assert.match(ctx, /DISCIPLINE UPDATED: this conversation began on an earlier discipline release and 1\.238\.0 is now loaded/);
  assert.match(ctx, /Skill tool/);
});

test("DISC-459: a conversation that began after the plugin arrived (a lost record, a resume under a new id) stays silent", () => {
  const e = env("1.238.0", "1.238.0");
  e.env.CLAUDE_PLUGIN_ROOT = synced(e, "1.238.0", ["1.238.0", "1.237.0"]);
  assert.equal(wakeWith(e, "lost", transcript(e, [asked, answered, asked], LATER)).stdout, "");
  assert.equal(wakeWith(e, "quoted", transcript(e, [asked, said("PLUGIN STALE: discipline 1.237.0 is loaded"), answered], LATER)).stdout, "");
});

test("DISC-459: a fresh conversation, or one whose transcript names the loaded version, stays silent and is not read again", () => {
  const e = env("1.238.0", "1.238.0");
  e.env.CLAUDE_PLUGIN_ROOT = synced(e, "1.238.0", ["1.238.0"]);
  const fresh = transcript(e, [asked]);
  assert.equal(spawnSync(process.execPath, [hook, "start"], { input: JSON.stringify({ session_id: "new", transcript_path: fresh }), env: e.env, encoding: "utf8" }).stdout, "");
  writeFileSync(fresh, [asked, answered, asked].map((l) => JSON.stringify({ timestamp: AGO, ...l })).join("\n"));
  assert.equal(wakeWith(e, "new", fresh, 1).stdout, "", "its own later turns are not an older hook's");
  const cur = transcript(e, [asked, said("DISCIPLINE UPDATED: this conversation began on discipline 1.237.0 and 1.238.0 is now loaded"), answered]);
  assert.equal(wakeWith(e, "other", cur).stdout, "");
});

// Review round 2 (#327) red: the account sync stamps every plugin file's mtime 1980-01-01 (seen on disk: plugin.json and CHANGED.txt
// at 1980, the folders at the real time), so the arrival time must come from when the files were written, not their stamp.
test("DISC-459: a synced plugin whose files carry the sync's 1980 stamp still counts as arriving after the conversation began", () => {
  const e = env("1.238.0", "1.238.0");
  const root = synced(e, "1.238.0", ["1.238.0", "1.237.0"]);
  const y1980 = new Date("1980-01-01T00:00:00Z");
  for (const f of [root, join(root, ".claude-plugin"), join(root, ".claude-plugin", "plugin.json"), join(root, "CHANGED.txt")]) utimesSync(f, y1980, y1980);
  e.env.CLAUDE_PLUGIN_ROOT = root;
  const tp = transcript(e, [asked, said("PLUGIN STALE: discipline 1.237.0 is loaded but 1.238.0 is released."), answered]);
  assert.match(ctxOf(wakeWith(e, "coord", tp)), /began on discipline 1\.237\.0 and 1\.238\.0 is now loaded/);
});

// Coordinator facts (6 Dec 13:54): a cloud coordinator's transcript is not on its container's disk (no ~/.claude/projects, no .jsonl
// anywhere), so the transcript cannot say where its conversation began. The record and the SessionStart source must.
test("DISC-459: with no transcript on disk, a record an earlier copy left without telling anything is told once, from that release or earlier", () => {
  const e = env("1.238.1", "1.238.1");
  e.env.CLAUDE_PLUGIN_ROOT = synced(e, "1.238.1", ["1.238.1", "1.238.0", "1.237.0"]);
  mkdirSync(join(e.env.HOME, ".claude"), { recursive: true });
  writeFileSync(join(e.env.HOME, ".claude", "plugin-told-by-session.json"), JSON.stringify({ coord: { told: "1.238.0" } }));
  const ctx = ctxOf(wakeWith(e, "coord", join(e.dir, "not-on-disk.jsonl")));
  assert.match(ctx, /began on discipline 1\.238\.0 or earlier and 1\.238\.1 is now loaded/);
  assert.ok(ctx.includes("entry for 1.238.0") && ctx.includes("entry for 1.238.1") && !ctx.includes("entry for 1.237.0"), "its own release's notes too");
  assert.equal(wakeWith(e, "coord", join(e.dir, "not-on-disk.jsonl"), 1).stdout, "", "told once");
});

test("DISC-459: with no transcript on disk, a resumed conversation this copy has never seen is told once; a fresh one is not", () => {
  const e = env("1.238.1", "1.238.1");
  e.env.CLAUDE_PLUGIN_ROOT = synced(e, "1.238.1", ["1.238.1"]);
  const startAs = (sid, source) => spawnSync(process.execPath, [hook, "start"], { input: JSON.stringify({ session_id: sid, source, transcript_path: join(e.dir, "none.jsonl") }), env: e.env, encoding: "utf8" });
  assert.match(ctxOf(startAs("coord", "resume")), /began on an earlier discipline release and 1\.238\.1 is now loaded/);
  assert.equal(startAs("coord", "resume").stdout, "", "told once");
  assert.equal(startAs("fresh", "startup").stdout, "");
  assert.equal(startAs("fresh", "resume").stdout, "", "a conversation this copy started is not told on its own resume");
});

test("DISC-486: the SessionStart entry also fires on compact, so a compaction cannot summarise the stale notice away", async () => {
  const { readFileSync } = await import("node:fs");
  const hooks = JSON.parse(readFileSync(new URL("../hooks.json", import.meta.url), "utf8"));
  const entry = hooks.hooks.SessionStart.find((h) => h.hooks.some((x) => /plugin-freshness\.mjs start/.test(x.command)));
  assert.ok(entry, "plugin-freshness start is a SessionStart hook");
  assert.deepEqual(entry.matcher.split("|").sort(), ["compact", "resume", "startup"]);
  const e = env("1.181.0", "1.198.0");
  const r = spawnSync(process.execPath, [hook, "start"], { input: JSON.stringify({ session_id: "c", source: "compact" }), env: e.env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /PLUGIN STALE|1\.198\.0/);
});
