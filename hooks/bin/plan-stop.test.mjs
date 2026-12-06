// DISC-437: a thread goes quiet only when every checklist step is done, running, or ends "(waiting on <wait word> …)".
// Run: node --test hooks/bin/plan-stop.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WAITS, waitsOn } from "./plan-stop.mjs";

const hook = fileURLToPath(new URL("./plan-stop.mjs", import.meta.url));
const user = (text) => ({ type: "user", message: { content: text } });
const said = (text) => ({ type: "assistant", message: { content: [{ type: "text", text }] } });
const called = (name, input = {}, id = "t") => ({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const result = (id = "t") => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] } });
const plan = (...lines) => [called("mcp__hearthbot__update_progress_checklist", { text: ["Work", "", ...lines].join("\n") }, "p"), result("p")];
const WAKE = '<wake reason="mention"><message>go</message></wake>';

function run(entries, { stopActive = false, files = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ps-"));
  for (const [rel, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); }
  const transcript = join(dir, "t.jsonl");
  writeFileSync(transcript, entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const env = { ...process.env, HOME: dir, CLAUDE_CODE_REMOTE: "true", DISCIPLINE_VAULT_ROOT: "none" };
  const r = spawnSync(process.execPath, [hook], { input: JSON.stringify({ transcript_path: transcript, stop_hook_active: stopActive }), env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout) : null;
}

test("an unstarted step with no wait holds the turn once, with no vault present, and names the step and the wait words", () => {
  const t = [user(WAKE), ...plan("✓ Read", "○ Build the check"), said("done for now")];
  const out = run(t);
  assert.equal(out?.decision, "block");
  assert.match(out.reason, /○ Build the check/);
  assert.match(out.reason, /\(waiting on <word> …\)/);
  for (const w of WAITS) assert.ok(out.reason.includes(w), w);
  assert.equal(run(t, { stopActive: true }), null);
});

test("every step done, or an open step ending (waiting on <wait word> …), lets the turn end", () => {
  assert.equal(run([user(WAKE), ...plan("✓ Read", "✓ Build"), said("ok")]), null);
  assert.equal(run([user(WAKE), ...plan("✓ Read", "○ Release (waiting on go from Jarrad)"), called("mcp__hearthbot__message_coordinator", { text: "For Jarrad: go to release 1.2.0? PR: https://x" }, "m"), result("m"), said("ok")]), null);
  assert.equal(run([user(WAKE), ...plan("✱ Merge (waiting on merge of PR 771)"), said("ok")]), null);
});

test("each wait word is accepted as the first word after 'waiting on', alone or followed by detail", () => {
  assert.deepEqual(WAITS, ["review", "merge", "answer", "look", "go", "wake", "build", "thread"]);
  for (const w of WAITS) {
    assert.equal(waitsOn(`○ X (waiting on ${w})`), true, w);
    assert.equal(waitsOn(`○ X (waiting on ${w} of PR 12, then the Mac job)`), true, w);
    assert.equal(waitsOn(`✱ X (waiting on ${w[0].toUpperCase()}${w.slice(1)} 4)  `), true, `${w} capitalised, trailing space`);
  }
});

test("any other ending is refused: the sentences that slipped, the one that tripped, and near misses", () => {
  for (const l of [
    "○ Merge PR 12 (blocked by stuff)", // slipped (findings D-09)
    "○ Ship (waiting on later today)", // slipped
    "○ Merge PR 12 (waiting on things to settle)", // slipped
    "○ Merge PR 12 (blocked by it)",
    "○ Merge PR 12 (needs the review of PR 12)", // tripped before; the list now says how to write it
    "○ Merge PR 12 — waiting on the review of PR 12", // no parenthesis
    "○ X (waiting to see)", "○ X (waiting on tbd)", "○ X (waiting for review)", "○ X (blocked by the Mac job)",
    "○ X (waiting on his answer)", // the wait word comes first
    "○ X (waiting on reviewers)", "○ X (waiting on golive)", // a longer word is not the wait word
    "○ X (waiting on review) and then ship", // the wait is not the end of the line
    "○ X (waiting on )", "○ X",
  ]) assert.equal(waitsOn(l), false, l);
  assert.equal(waitsOn("○ Merge PR 12 (waiting on review of PR 12)"), true);
  assert.equal(run([user(WAKE), ...plan("○ Merge PR 12 (blocked by stuff)"), said("ok")])?.decision, "block");
  assert.equal(run([user(WAKE), ...plan("○ Merge PR 12 (needs the review of PR 12)"), said("ok")])?.decision, "block");
  assert.equal(run([user(WAKE), ...plan("○ Merge PR 12 (waiting on review of PR 12)"), said("ok")]), null);
});

test("a running step needs something left running: a background agent, job, wake or PR watch counts; a foreground agent does not", () => {
  const base = [user(WAKE), ...plan("✓ Read", "✱ Build")];
  assert.equal(run([...base, said("working")])?.decision, "block");
  assert.equal(run([...base, called("Agent", { run_in_background: false }, "a"), result("a"), said("x")])?.decision, "block");
  for (const [n, i] of [["Agent", {}], ["Bash", { run_in_background: true }], ["Workflow", {}],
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

test("the hold says how to write the line when the step is already running", () => {
  const out = run([user(WAKE), ...plan("✱ Build"), said("x")]);
  assert.match(out.reason, /If it is already running or cannot start yet, end the line "\(waiting on <word> …\)"/);
});

test("no checklist, or a thread resolved this turn, is never held", () => {
  assert.equal(run([user(WAKE), said("answer")]), null);
  assert.equal(run([user(WAKE), ...plan("○ Leftover"), called("mcp__hearthbot__set_thread_resolved", { resolved: true }, "r"), result("r"), said("x")]), null);
});

test("D-26: retired machinery earns no pass: a wrapped-session sentence, a helper-session marker file, a create_session call", () => {
  assert.equal(run([user(WAKE), ...plan("○ Leftover"), said("This session is wrapped. Continue in a new one.")])?.decision, "block");
  assert.equal(run([user(WAKE), ...plan("○ Leftover"), said("x")], { files: { ".claude/helper-session": "1" } })?.decision, "block");
  assert.equal(run([user(WAKE), ...plan("✱ Build"), called("mcp__claude-code-remote__create_session", {}, "a"), result("a"), said("x")])?.decision, "block");
});

test("hooks.json runs plan-stop on Stop", async () => {
  const { readFileSync } = await import("node:fs");
  const h = JSON.parse(readFileSync(fileURLToPath(new URL("../hooks.json", import.meta.url)), "utf8"));
  assert.ok(h.hooks.Stop.some((g) => g.hooks.some((x) => x.command.includes("plan-stop.mjs"))));
});

// DISC-458 (operator 6 Dec: "there's also things needed from me in threads that the coordinator is not making me aware of"):
// a step newly waiting on him (go, answer, look) must reach the coordinator's open-asks list the same turn, by a
// message_coordinator whose text starts "For Jarrad:", or as the thread's own decision card.
const before = (...lines) => [called("mcp__hearthbot__update_progress_checklist", { text: ["Work", "", ...lines].join("\n") }, "p0"), result("p0")];
const toCoord = (text) => [called("mcp__hearthbot__message_coordinator", { text }, "m"), result("m")];
test("DISC-458: a step newly waiting on his go with no ask sent holds the turn and says how to send it", () => {
  const t = [user(WAKE), ...before("✱ Measure"), user(WAKE), ...plan("✓ Measure", "○ Frame rate on the Mac (waiting on go from Jarrad for Mac time)"), said("sent")];
  const out = run(t);
  assert.equal(out?.decision, "block");
  assert.match(out.reason, /Frame rate on the Mac/);
  assert.match(out.reason, /For Jarrad:/);
});
test("DISC-458: the same wait with a For Jarrad message to the coordinator this turn passes", () => {
  const t = [user(WAKE), ...plan("○ Frame rate on the Mac (waiting on go from Jarrad for Mac time)"), ...toCoord("For Jarrad: go for 20 minutes of Mac time to measure frame rate. Preview: https://x")];
  assert.equal(run(t), null);
});
test("DISC-458: the thread's own decision card this turn passes", () => {
  const t = [user(WAKE), ...plan("○ Pick the wave (waiting on answer from Jarrad on the card)"), called("mcp__hearthbot__request_decision", { question: "q", options: [] }, "d"), result("d")];
  assert.equal(run(t), null);
});
test("DISC-458: a wait on him already on the checklist before this turn is not asked again, and a review wait is not his", () => {
  const t = [user(WAKE), ...before("○ Frame rate on the Mac (waiting on go from Jarrad for Mac time)"), user(WAKE), ...plan("○ Frame rate on the Mac (waiting on go from Jarrad for Mac time)", "○ Merge (waiting on review of PR 3)")];
  assert.equal(run(t), null);
});
