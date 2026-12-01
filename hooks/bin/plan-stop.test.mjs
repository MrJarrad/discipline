// DISC-437: a thread goes quiet only when every checklist step is done, running, or blocked by a named thing.
// Run: node --test hooks/bin/plan-stop.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { named } from "./plan-stop.mjs";

const hook = fileURLToPath(new URL("./plan-stop.mjs", import.meta.url));
const user = (text) => ({ type: "user", message: { content: text } });
const said = (text) => ({ type: "assistant", message: { content: [{ type: "text", text }] } });
const called = (name, input = {}, id = "t") => ({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const result = (id = "t") => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] } });
const plan = (...lines) => [called("mcp__hearthbot__update_progress_checklist", { text: ["Work", "", ...lines].join("\n") }, "p"), result("p")];
const WAKE = '<wake reason="mention"><message>go</message></wake>';

function run(entries, { stopActive = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ps-"));
  const transcript = join(dir, "t.jsonl");
  writeFileSync(transcript, entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const env = { ...process.env, HOME: dir, CLAUDE_CODE_REMOTE: "true", DISCIPLINE_VAULT_ROOT: "none" };
  const r = spawnSync(process.execPath, [hook], { input: JSON.stringify({ transcript_path: transcript, stop_hook_active: stopActive }), env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout) : null;
}

test("an unstarted step with no named blocker holds the turn once, with no vault present, and names the step", () => {
  const t = [user(WAKE), ...plan("✓ Read", "○ Build the check"), said("done for now")];
  const out = run(t);
  assert.equal(out?.decision, "block");
  assert.match(out.reason, /○ Build the check/);
  assert.match(out.reason, /blocked by X/);
  assert.equal(run(t, { stopActive: true }), null);
});

test("every step done, or a step blocked by a named thing, lets the turn end", () => {
  assert.equal(run([user(WAKE), ...plan("✓ Read", "✓ Build"), said("ok")]), null);
  assert.equal(run([user(WAKE), ...plan("✓ Read", "○ Release (waiting on Jarrad's go)"), said("ok")]), null);
  assert.equal(run([user(WAKE), ...plan("✱ Merge (blocked by PR 771's gate fix)"), said("ok")]), null);
});

test("'waiting to see' and other vague reasons are not a named blocker", () => {
  for (const l of ["○ X (waiting to see)", "○ X (waiting on later)", "○ X (blocked by tbd)", "○ X (waiting on nothing)", "○ X (waiting for ?)", "○ X (waiting on wait and see)"])
    assert.equal(named(l), false, l);
  for (const l of ["○ X (waiting on his answer)", "○ X (blocked by the Mac job)", "○ X (waiting for review)"])
    assert.equal(named(l), true, l);
  assert.equal(run([user(WAKE), ...plan("○ Measure (waiting to see)"), said("ok")])?.decision, "block");
});

test("a running step needs something left running: a background agent, job, helper, wake or PR watch counts; a foreground agent does not", () => {
  const base = [user(WAKE), ...plan("✓ Read", "✱ Build")];
  assert.equal(run([...base, said("working")])?.decision, "block");
  assert.equal(run([...base, called("Agent", { run_in_background: false }, "a"), result("a"), said("x")])?.decision, "block");
  for (const [n, i] of [["Agent", {}], ["Bash", { run_in_background: true }], ["Workflow", {}], ["mcp__claude-code-remote__create_session", {}],
    ["mcp__claude-code-remote__send_later", {}], ["mcp__claude-code-remote__subscribe_pr_activity", {}], ["mcp__hearthbot__start_remote_control", {}]])
    assert.equal(run([...base, called(n, i, "a"), result("a"), said("x")]), null, n);
});

test("a wait started before both the checklist and this turn does not keep a later running step alive", () => {
  const t = [user(WAKE), called("mcp__claude-code-remote__send_later", {}, "a"), result("a"), user("next"), ...plan("✱ Build"), said("x")];
  assert.equal(run(t)?.decision, "block");
  // launched after the checklist was posted in an earlier turn, and the new turn just answers a question: still running
  const t2 = [user(WAKE), ...plan("✱ Build"), called("Agent", {}, "a"), result("a"), user("how's it going?"), said("still building")];
  assert.equal(run(t2), null);
});

test("review #307 red 1: an agent launched before the checklist still counts as running in a later turn, until its task-notification says it finished", () => {
  const launched = [user(WAKE), called("Agent", {}, "toolu_A"), result("toolu_A"), ...plan("✱ Review (reviewer running)"), said("x")];
  const note = (status) => user(`<task-notification>\n<task-id>a1</task-id>\n<tool-use-id>toolu_A</tool-use-id>\n<status>${status}</status>\n</task-notification>`);
  const later = [...launched, user('<wake reason="external-event">PR subscribed</wake>'), said("nothing new")];
  assert.equal(run(launched), null);
  assert.equal(run(later), null);
  assert.equal(run([...launched, note("running"), said("x")]), null);
  assert.equal(run([...launched, note("completed"), said("done")])?.decision, "block");
  const bash = [user(WAKE), called("Bash", { run_in_background: true }, "toolu_B"), result("toolu_B"), user("next"), ...plan("✱ Build"), said("x")];
  assert.equal(run(bash), null);
});

test("the hold says what to do when the step is already running, before telling it to start", () => {
  const out = run([user(WAKE), ...plan("✱ Build"), said("x")]);
  assert.match(out.reason, /If it is already running, say so on the line/);
});

test("no checklist, a thread resolved this turn, or a wrapped session is never held", () => {
  assert.equal(run([user(WAKE), said("answer")]), null);
  assert.equal(run([user(WAKE), ...plan("○ Leftover"), called("mcp__hearthbot__set_thread_resolved", { resolved: true }, "r"), result("r"), said("x")]), null);
  assert.equal(run([user(WAKE), ...plan("○ Leftover"), said("This session is wrapped. Continue in a new one.")]), null);
});

test("hooks.json runs plan-stop on Stop", async () => {
  const { readFileSync } = await import("node:fs");
  const h = JSON.parse(readFileSync(fileURLToPath(new URL("../hooks.json", import.meta.url)), "utf8"));
  assert.ok(h.hooks.Stop.some((g) => g.hooks.some((x) => x.command.includes("plan-stop.mjs"))));
});
