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
/* what a background Agent call returns at once; a foreground one returns the subagent's report instead */
const launchedAgent = (id = "t") => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: "Async agent launched successfully. The agent is working in the background." }] } });
const plan = (...lines) => [called("mcp__hearthbot__update_progress_checklist", { text: ["Work", "", ...lines].join("\n") }, "p"), result("p")];
const WAKE = '<wake reason="mention"><message>go</message></wake>';
const SPAWN = '<wake reason="spawn"><message>start</message></wake>';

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
  assert.equal(run([user(WAKE), ...plan("✓ Read", "○ Release (waiting on go from Jarrad)"), said("ok")]), null);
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
    assert.equal(run([...base, called(n, i, "a"), n === "Agent" ? launchedAgent("a") : result("a"), said("x")]), null, n);
});

test("a wait started before both the checklist and this turn does not keep a later running step alive", () => {
  const t = [user(WAKE), called("mcp__claude-code-remote__send_later", {}, "a"), result("a"), user("next"), ...plan("✱ Build"), said("x")];
  assert.equal(run(t)?.decision, "block");
  // launched after the checklist was posted in an earlier turn, and the new turn just answers a question: still running
  const t2 = [user(WAKE), ...plan("✱ Build"), called("Agent", {}, "a"), launchedAgent("a"), user("how's it going?"), said("still building")];
  assert.equal(run(t2), null);
});

test("review #307 red 1: an agent launched before the checklist still counts as running in a later turn, until its task-notification says it finished", () => {
  const launched = [user(WAKE), called("Agent", {}, "toolu_A"), launchedAgent("toolu_A"), ...plan("✱ Review (reviewer running)"), said("x")];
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
// a thread's step newly waiting on him (go, or an answer or look from him) must reach the coordinator's open-asks list the
// same turn, by a message_coordinator whose text starts "For Jarrad:".
const before = (...lines) => [called("mcp__hearthbot__update_progress_checklist", { text: ["Work", "", ...lines].join("\n") }, "p0"), result("p0")];
const toCoord = (text) => [called("mcp__hearthbot__message_coordinator", { text }, "m"), result("m")];
const MAC = "○ Frame rate on the Mac (waiting on go from Jarrad for Mac time)";
test("DISC-458: a thread's step newly waiting on his go with no ask sent holds the turn and says how to send it", () => {
  const out = run([user(SPAWN), ...before("✱ Measure"), user(WAKE), ...plan("✓ Measure", MAC), said("sent")]);
  assert.equal(out?.decision, "block");
  assert.match(out.reason, /Frame rate on the Mac/);
  assert.match(out.reason, /For Jarrad:/);
});
test("DISC-458: the same wait with a For Jarrad message to the coordinator this turn passes", () => {
  assert.equal(run([user(SPAWN), ...plan(MAC), ...toCoord("For Jarrad: go for 20 minutes of Mac time? https://x")]), null);
});
test("DISC-458: a decision card alone does not reach the coordinator's list, so it still holds", () => {
  const t = [user(SPAWN), ...plan("○ Pick the wave (waiting on answer from Jarrad on the card)"), called("mcp__hearthbot__request_decision", { question: "q", options: [] }, "d"), result("d")];
  assert.equal(run(t)?.decision, "block");
});
test("DISC-458: a wait already on the checklist before this turn, or one on an agent, is not his new ask", () => {
  assert.equal(run([user(SPAWN), ...before(MAC), user(WAKE), ...plan(MAC, "○ Merge (waiting on review of PR 3)", "○ Copy (waiting on answer from the Portfolio thread)", "○ Shot (waiting on look by the reviewer agent)")]), null);
});
test("DISC-458: a coordinator (no spawn wake) is not asked to message itself", () => {
  assert.equal(run([user(WAKE), ...plan(MAC)]), null);
});

const card = (q = "Does the 404 landing look right now?") => [called("mcp__hearthbot__request_decision", { question: q, options: [{ label: "Looks right", consequence: "keep" }, { label: "Still jumps", consequence: "look again" }], recommended: 0 }, "c"), result("c")];
const post = (text) => [called("mcp__hearthbot__post_message", { text }, "m"), result("m")];

test("DISC-461: a thread's card with no linked message beside it holds the turn once, checklist or not, and says what to post", () => {
  for (const t of [[user(SPAWN), ...card()], [user(SPAWN), ...plan("✓ Build", "○ Look (waiting on look from Jarrad)"), ...card(), [called("mcp__hearthbot__message_coordinator", { text: "For Jarrad: look at https://p.dev" }, "k"), result("k")]].flat()]) {
    const out = run(t);
    assert.equal(out?.decision, "block");
    assert.match(out.reason, /DISC-461/);
    assert.match(out.reason, /post_message/);
    assert.match(out.reason, /never reposted/);
    assert.equal(run(t, { stopActive: true }), null);
  }
  assert.equal(run([user(SPAWN), ...card(), ...post("404 board landing: it now rests on the board's top edge.")])?.decision, "block", "context without the link he reviews from still holds");
});

test("DISC-461: the card and a message with its link in the same turn pass, in either order", () => {
  const msg = post("404 board landing: the hoverboard now settles on the board's top edge instead of jumping. [Open preview](https://preview.jarrad.design/404)");
  assert.equal(run([user(SPAWN), ...card(), ...msg]), null);
  assert.equal(run([user(SPAWN), ...msg, ...card()]), null);
});

test("DISC-461: a link posted in an earlier turn does not cover a later card; a coordinator (no spawn wake) is not checked here", () => {
  const msg = post("[Open preview](https://preview.jarrad.design/404)");
  assert.equal(run([user(SPAWN), ...msg, user(WAKE), ...card()])?.decision, "block");
  assert.equal(run([user(WAKE), ...card()]), null);
});

test("DISC-461 review: ask_decision and post_thread_card count as cards; a missed link and a missed For Jarrad ask are held together", () => {
  for (const n of ["mcp__hearthbot__ask_decision", "mcp__hearthbot__post_thread_card"]) assert.equal(run([user(SPAWN), called(n, { question: "Look right?" }, "c"), result("c")])?.decision, "block", n);
  const out = run([user(SPAWN), ...plan("✓ Build", "○ Look (waiting on look from Jarrad)"), ...card()]);
  assert.match(out.reason, /DISC-461/);
  assert.match(out.reason, /DISC-458/);
});

// DISC-488 (operator 12 Dec, after a Portfolio audit thread finished with its fix order only in prose: "it just seems like it's not got
// a clear next step"; "it's on the coordinator to ensure work doesn't stall"): a finishing thread names its next steps by key.
const coord = (text) => [called("mcp__hearthbot__message_coordinator", { text }, "m"), result("m")];
const resolve = () => [called("mcp__hearthbot__set_thread_resolved", { resolved: true }, "r"), result("r")];

test("a thread whose checklist goes all done with no Next: is held once, and told to file rows and send their ids", () => {
  const t = [user(SPAWN), ...plan("✓ Hunt duplicates", "✓ File the ranked audit (PR 2408)", "✓ Send Jarrad the summary"), said("An independent review of the note is next.")];
  const out = run(t);
  assert.equal(out?.decision, "block");
  assert.match(out.reason, /DISC-488/);
  assert.match(out.reason, /row-add\.mjs --to backlog/);
  assert.match(out.reason, /"Next:"/);
  assert.match(out.reason, /Next: none \(<why>\)/);
  assert.equal(run(t, { stopActive: true }), null);
});

test("resolving with no Next: is held too; a Next: naming a row, or a Next: none message with its why, lets it finish", () => {
  assert.equal(run([user(SPAWN), ...plan("✓ Audit"), user(WAKE), ...resolve(), said("done")])?.decision, "block");
  assert.equal(run([user(SPAWN), ...plan("✓ Audit"), ...coord("Next: PF-1840 (behaviour harness), PF-1841"), said("done")]), null);
  assert.equal(run([user(SPAWN), ...coord("Next: PF-1840"), ...plan("✓ Audit"), said("done")]), null, "either order in the finishing turn");
  assert.equal(run([user(SPAWN), ...plan("✓ Refresh the mirror"), ...coord("Next: none (the mirror is current; nothing follows)"), said("done")]), null);
  assert.equal(run([user(SPAWN), ...plan("✓ Refresh the mirror", "✓ Next: none (the mirror is current)"), said("done")])?.decision, "block", "a checklist line alone never reaches the coordinator (DISC-492)");
});

test("a Next: with no row id or a bare none does not count, nor one sent before the work finished", () => {
  for (const text of ["Next: the canvas-first work will fold it in", "Next: none"])
    assert.equal(run([user(SPAWN), ...plan("✓ Audit"), ...coord(text), said("done")])?.decision, "block", text);
  assert.equal(run([user(SPAWN), ...coord("Next: PF-1"), ...plan("✓ Audit", "○ Fix (waiting on review of PR 9)"), user(WAKE), ...plan("✓ Audit", "✓ Fix"), said("done")])?.decision, "block", "named before the last step finished");
});

test("a coordinator (no spawn wake) and a thread with an open waiting step are not asked for Next:", () => {
  assert.equal(run([user(WAKE), ...plan("✓ Read", "✓ Build"), said("ok")]), null);
  assert.equal(run([user(SPAWN), ...plan("✓ Build", "○ Merge (waiting on review of PR 12)"), said("ok")]), null);
});

test("DISC-438: an Agent that ran in the foreground and returned its report inline is not counted as running", () => {
  const ran = [user(WAKE), ...plan("✱ Review"), called("Agent", {}, "toolu_F"), result("toolu_F"), said("x")];
  assert.equal(run(ran)?.decision, "block");
  const quoting = { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_F", content: [{ type: "text", text: "Reviewed the hook: a job running in the background shows output_file and launched successfully." }] }] } };
  assert.equal(run([user(WAKE), ...plan("✱ Review"), called("Agent", {}, "toolu_F"), quoting, said("x")])?.decision, "block", "a report that quotes the launch words is still a foreground report");
  const arrayForm = { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_H", content: [{ type: "text", text: "Async agent launched successfully. Working." }] }] } };
  assert.equal(run([user(WAKE), ...plan("✱ Review"), called("Agent", {}, "toolu_H"), arrayForm, said("x")]), null);
  const pending = [user(WAKE), ...plan("✱ Review"), called("Agent", {}, "toolu_G"), said("x")];
  assert.equal(run(pending), null, "a call with no result yet stays counted");
});

// Review round 1 (#352) ambers.
test("a Next: line after a For Jarrad: line in one message counts as both; a no-checklist thread that named Next: earlier may resolve", () => {
  assert.equal(run([user(SPAWN), ...plan("✓ Audit"), ...coord("For Jarrad: which blur? https://x\nNext: PF-1840"), said("done")]), null);
  assert.equal(run([user(SPAWN), ...coord("Next: PF-1840"), said("ok"), user(WAKE), ...resolve(), said("done")]), null);
  assert.equal(run([user(SPAWN), user(WAKE), ...resolve(), said("done")])?.decision, "block", "no checklist and no Next: is still held");
  assert.equal(run([user(SPAWN), ...plan("✓ Audit"), ...coord("Next: (after PF-1840)"), said("done")])?.decision, "block", "an id only in parentheses is detail");
});
