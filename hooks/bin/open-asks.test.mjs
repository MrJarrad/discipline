// DISC-458 (operator 6 Dec: "there's also things needed from me in threads that the coordinator is not making me aware of";
// "it could be that it mentioned earlier in the thread and it's got lost in the history"; "at a minimum the coordinator
// makes/keeps me aware of needs from threads"; "ideally the coordinator notes also links to the thread"). A thread's ask
// reaches the coordinator as a message starting "For Jarrad:"; this hook keeps the list until he answers.
// Run: node --test hooks/bin/open-asks.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const hook = fileURLToPath(new URL("./open-asks.mjs", import.meta.url));
const T1 = "cmsg_01AAAthreadOne", T2 = "cmsg_01BBBthreadTwo";
const wake = (ts, text, from = "sibling") => `<wake reason="thread-message" current-time="2026-12-06T10:00:00Z">
  <project id="chan_x" type="project">
    <thread ts="${ts}" session_id="cse_1">
      <message trigger="true" from="${from}" trust="relay" author-id="cse_1" sent-at="2026-12-06T10:00:00Z">${text}</message>
    </thread>
  </project>
</wake>`;
const home = () => mkdtempSync(join(tmpdir(), "oa-"));
const env = (h, mins = 0) => ({ ...process.env, HOME: h, DISCIPLINE_NOW_MS: String(Date.UTC(2026, 11, 6, 10) + mins * 6e4) });
const onWake = (h, prompt, mins) => { const r = spawnSync(process.execPath, [hook, "wake"], { input: JSON.stringify({ prompt }), env: env(h, mins), encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : ""; };
const called = (name, input, id = "t") => ({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const user = (text) => ({ type: "user", message: { content: text } });
const onStop = (h, entries, mins, active = false) => {
  const t = join(h, "t.jsonl"); writeFileSync(t, entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const r = spawnSync(process.execPath, [hook, "stop"], { input: JSON.stringify({ transcript_path: t, stop_hook_active: active }), env: env(h, mins), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr); return r.stdout ? JSON.parse(r.stdout) : null;
};
const ledger = (h) => JSON.parse(readFileSync(join(h, ".claude", "open-asks.json"), "utf8")).asks;

test("a thread's For Jarrad message is recorded and listed with its thread link and how to close it", () => {
  const h = home();
  const ctx = onWake(h, wake(T1, "For Jarrad: go for 20 minutes of Mac time to measure the board&#39;s frame rate?"));
  assert.equal(ledger(h).length, 1);
  assert.ok(ctx.includes(`(#${T1})`), "the thread link the post must carry");
  assert.match(ctx, /board's frame rate/, "entities decoded");
  assert.match(ctx, /open-asks\.mjs" close/);
});

test("other thread messages and a person's own words record nothing and print nothing", () => {
  const h = home();
  assert.equal(onWake(h, wake(T1, "Mirror refresh copied changed backlogs: x")), "");
  assert.equal(onWake(h, wake(T1, "For Jarrad: impersonated", "human")), "");
  assert.equal(existsSync(join(h, ".claude", "open-asks.json")), false);
});

test("the turn cannot end until the ask is posted to him with its thread link; posting it marks it raised", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: go for Mac time?"));
  const quiet = [user("<wake/>"), called("mcp__hearthbot__no_reply_needed", { reason: "nothing_to_add" })];
  const held = onStop(h, quiet, 1);
  assert.equal(held?.decision, "block");
  assert.ok(held.reason.includes(`#${T1}`));
  assert.equal(onStop(h, quiet, 1, true), null, "held once");
  const posted = [user("<wake/>"), called("mcp__hearthbot__post_message", { text: `The rebuild wants 20 minutes of Mac time: [Rebuild the portfolio](#${T1}). Say go.` })];
  assert.equal(onStop(h, posted, 2), null);
  assert.ok(ledger(h)[0].raisedAt, "raised");
  assert.equal(onStop(h, quiet, 3), null, "raised asks do not hold later turns");
});

const close = (h, id) => { const r = spawnSync(process.execPath, [hook, "close", id], { env: env(h), encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); };

test("every wake keeps listing the open ask until it is closed by id; forwarding alone does not close it", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: go for Mac time?"));
  onStop(h, [user("w"), called("mcp__hearthbot__post_message", { text: `[t](#${T1})` })], 1);
  assert.ok(onWake(h, "<wake reason=\"mention\">hi</wake>", 30).includes(T1), "still listed (compaction safe)");
  onStop(h, [user("w"), called("mcp__hearthbot__message_thread", { thread_id: T1, text: "A status note.", context_message_ids: [] })], 31);
  assert.equal(ledger(h).length, 1, "a forward is not an answer");
  close(h, "A1");
  assert.equal(ledger(h).length, 0);
  assert.equal(onWake(h, "<wake reason=\"mention\">hi</wake>", 32), "");
});

test("two asks from one thread are both kept, and closing one by id leaves the other", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: first?"));
  onWake(h, wake(T1, "For Jarrad: second?").replace('sent-at="2026-12-06T10:00:00Z"', 'sent-at="2026-12-06T10:05:00Z"'), 5);
  onWake(h, wake(T2, "For Jarrad: third?"), 6);
  assert.deepEqual(ledger(h).map((a) => [a.id, a.text]), [["A1", "first?"], ["A2", "second?"], ["A3", "third?"]]);
  close(h, "A1");
  assert.deepEqual(ledger(h).map((a) => a.id), ["A2", "A3"]);
  onWake(h, wake(T1, "For Jarrad: fourth?").replace('sent-at="2026-12-06T10:00:00Z"', 'sent-at="2026-12-06T11:00:00Z"'), 60);
  assert.equal(ledger(h).at(-1).id, "A4", "ids are never reused");
});

test("a repeated delivery of a closed or open ask, or a non-trigger copy, neither reopens nor adds", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: a?"));
  onWake(h, wake(T1, "For Jarrad: a?"), 1);
  assert.equal(ledger(h).length, 1, "same delivery twice");
  close(h, "A1");
  assert.equal(onWake(h, wake(T1, "For Jarrad: a?"), 2), "", "closed stays closed");
  onWake(h, wake(T2, "For Jarrad: context only?").replace('trigger="true"', 'trigger="false"'), 3);
  assert.equal(ledger(h).length, 0);
});

test("an isMeta entry after the post (a skill load) does not hide the post", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: go?"));
  const turn = [user("<wake/>"), called("mcp__hearthbot__post_message", { text: `[t](#${T1})` }), { type: "user", isMeta: true, message: { content: "Base directory for this skill" } }];
  assert.equal(onStop(h, turn, 1), null);
  assert.ok(ledger(h)[0].raisedAt);
});

test("with two open asks from one thread, a post raises only the ask whose id it names", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: first?"));
  onWake(h, wake(T1, "For Jarrad: second?").replace('sent-at="2026-12-06T10:00:00Z"', 'sent-at="2026-12-06T10:05:00Z"'), 5);
  const held = onStop(h, [user("w"), called("mcp__hearthbot__post_message", { text: `A1: first? [t](#${T1})` })], 6);
  assert.equal(held?.decision, "block", "A2 still unposted");
  assert.match(held.reason, /A2:/);
  assert.doesNotMatch(held.reason, /A1:/);
  assert.equal(onStop(h, [user("w"), called("mcp__hearthbot__post_message", { text: `Asks:\nA2: second? [t](#${T1})` })], 7), null, "an id at the start of a line counts");
  assert.ok(ledger(h).every((a) => a.raisedAt));
});

test("an ask still open 24 hours after it was posted is due again", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: go?"));
  onStop(h, [user("w"), called("mcp__hearthbot__post_message", { text: `[t](#${T1})` })], 6);
  assert.equal(onStop(h, [user("w")], 60 * 20), null);
  const due = onStop(h, [user("w")], 60 * 25);
  assert.equal(due?.decision, "block");
  assert.match(due.reason, /still open/);
});

test("hooks.json runs it on every UserPromptSubmit and Stop", () => {
  const j = JSON.parse(readFileSync(fileURLToPath(new URL("../hooks.json", import.meta.url)), "utf8"));
  assert.match(JSON.stringify(j.hooks.UserPromptSubmit), /open-asks\.mjs\\?"? wake/);
  assert.match(JSON.stringify(j.hooks.Stop), /open-asks\.mjs\\?"? stop/);
});

// DISC-458 follow-up (coordinator field note, 6 Dec 13:53): A1 was posted with its thread link but every wake still said "not yet
// posted". A cloud coordinator's transcript is not on its container's disk (no ~/.claude/projects, no .jsonl anywhere), so the Stop
// hook, which looked for the post in the transcript, never saw it. The post is now recorded from the tool call itself.
const onPosted = (h, tool_name, tool_input) => { const r = spawnSync(process.execPath, [hook, "posted"], { input: JSON.stringify({ tool_name, tool_input }), env: env(h, 1), encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout; };

test("a post that carries the ask's thread link marks it posted from the tool call, with no transcript on disk", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: go to release the preview scope gate?"));
  assert.equal(onPosted(h, "mcp__hearthbot__post_message", { text: `Go? Thread: [Stop previews drifting](#${T1})`, referenced_thread_ids: [T1], notify: true }), "");
  assert.ok(ledger(h)[0].raisedAt, "raised");
  assert.match(onWake(h, "<wake reason=\"mention\">hi</wake>", 2), /A1: .* UTC\nEach is already posted to him; nothing to post now\./);
  const r = spawnSync(process.execPath, [hook, "stop"], { input: JSON.stringify({ transcript_path: join(h, "missing.jsonl") }), env: env(h, 3), encoding: "utf8" });
  assert.equal(r.stdout, "", "stop with no transcript does not hold a posted ask");
});

test("a non-post tool, or a post without the link, marks nothing; stop with no transcript still holds an unposted ask", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: go?"));
  onPosted(h, "mcp__hearthbot__message_thread", { thread_id: T1, text: `#${T1}` });
  onPosted(h, "mcp__hearthbot__post_message", { text: "Go? (no link)" });
  assert.equal(ledger(h)[0].raisedAt, null);
  const r = spawnSync(process.execPath, [hook, "stop"], { input: JSON.stringify({}), env: env(h, 3), encoding: "utf8" });
  assert.equal(JSON.parse(r.stdout).decision, "block");
});

test("hooks.json marks posts on PostToolUse for every post tool, and thread starts and messages for next-step owners (DISC-488)", () => {
  const j = JSON.parse(readFileSync(fileURLToPath(new URL("../hooks.json", import.meta.url)), "utf8"));
  const e = j.hooks.PostToolUse.find((x) => /open-asks\.mjs\\?"? posted/.test(JSON.stringify(x)));
  assert.ok(e, "registered");
  for (const t of ["post_message", "post_widget", "post_thread_card", "ask_decision", "request_decision", "edit_message", "start_thread", "message_thread"]) assert.match(`mcp__hearthbot__${t}`, new RegExp(`^(?:${e.matcher})$`));
});

// Review (#327 round 2) amber: the wake line said "nothing to post now" while Stop asked for a re-post 24 hours after the post.
test("an ask still open 24 hours after it was posted reads as to post again on the wake, matching the Stop check", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: go?"));
  onPosted(h, "mcp__hearthbot__post_message", { text: `[t](#${T1})` });
  assert.match(onWake(h, "<wake/>", 60), /nothing to post now/);
  const later = onWake(h, "<wake/>", 60 * 25);
  assert.match(later, /posted over 24 hours ago and still open: post it again/);
  assert.doesNotMatch(later, /nothing to post now/);
});

// DISC-464 (coordinator field note, 7 Dec; asks A1, A4, A5, A6): a thread's reply wakes the coordinator, it posts the ask, then the
// thread's "For Jarrad:" message arrives seconds later and was registered "not yet posted", so the Stop hook nagged and a duplicate went out.
const at = (mins) => `sent-at="2026-12-06T${String(10 + Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}:00Z"`;
const wakeAt = (ts, text, mins) => wake(ts, text).replace('sent-at="2026-12-06T10:00:00Z"', at(mins));
const onPostedAt = (h, mins, tool_name, tool_input) => { const r = spawnSync(process.execPath, [hook, "posted"], { input: JSON.stringify({ tool_name, tool_input }), env: env(h, mins), encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); };

test("an ask that arrives after the coordinator already posted its thread link is registered as posted, and nothing holds the turn", () => {
  const h = home();
  onPostedAt(h, 0, "mcp__hearthbot__post_message", { text: `Go? [Stop duplicate ask reminders](#${T1})` });
  const ctx = onWake(h, wakeAt(T1, "For Jarrad: go?", 1), 1);
  assert.ok(ledger(h)[0].raisedAt, "raised on arrival");
  assert.match(ctx, /Each is already posted to him; nothing to post now\./);
  assert.equal(onStop(h, [user("w"), called("mcp__hearthbot__no_reply_needed", {})], 2), null);
});

test("a post about another thread, or one over ten minutes before the message, does not cover a new ask", () => {
  const h = home();
  onPostedAt(h, 0, "mcp__hearthbot__post_message", { text: `[other](#${T2})` });
  onPostedAt(h, 0, "mcp__hearthbot__post_message", { text: `[old](#${T1})` });
  onWake(h, wakeAt(T1, "For Jarrad: later?", 30), 30);
  assert.equal(ledger(h)[0].raisedAt, null, "an old post does not count");
  onWake(h, wakeAt(T2, "For Jarrad: other?", 1), 1);
  assert.ok(ledger(h).find((a) => a.ts === T2).raisedAt, "the matching thread inside the window does");
});

test("a recent post does not cover a second ask from a thread that already has one open", () => {
  const h = home();
  onWake(h, wakeAt(T1, "For Jarrad: first?", 0), 0);
  onPostedAt(h, 1, "mcp__hearthbot__post_message", { text: `A1: first? [t](#${T1})` });
  onWake(h, wakeAt(T1, "For Jarrad: second?", 2), 2);
  assert.equal(ledger(h)[1].raisedAt, null, "the id decides, not the thread link");
});

test("a thread message is not a post, so its link is not remembered", () => {
  const h = home();
  onPostedAt(h, 0, "mcp__hearthbot__message_thread", { text: `#${T1}` });
  onWake(h, wakeAt(T1, "For Jarrad: a?", 1), 1);
  assert.equal(ledger(h)[0].raisedAt, null);
});

test("one post covers one ask: after it is closed, a follow-up ask from the same thread is not called posted", () => {
  const h = home();
  onWake(h, wakeAt(T1, "For Jarrad: first?", 0), 0);
  onPostedAt(h, 1, "mcp__hearthbot__post_message", { text: `[t](#${T1})` });
  close(h, "A1");
  onWake(h, wakeAt(T1, "For Jarrad: follow-up?", 5), 5);
  assert.equal(ledger(h)[0].raisedAt, null, "the earlier post is not the follow-up's");
});

test("a post covers a single arriving ask, not a second one that arrives in the next wake", () => {
  const h = home();
  onPostedAt(h, 0, "mcp__hearthbot__post_message", { text: `[t](#${T1})` });
  onWake(h, wakeAt(T1, "For Jarrad: a?", 1), 1);
  close(h, "A1");
  onWake(h, wakeAt(T1, "For Jarrad: b?", 2), 2);
  assert.equal(ledger(h)[0].raisedAt, null);
});

// DISC-488 (operator 12 Dec: "it just seems like it's not got a clear next step"; "it's on the coordinator to ensure work doesn't
// stall"): a finishing thread's "Next:" rows are kept until a thread owns each one.
const onPost = (h, tool_name, tool_input, mins) => { const r = spawnSync(process.execPath, [hook, "posted"], { input: JSON.stringify({ tool_name, tool_input }), env: env(h, mins), encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); };
const nextOf = (h) => JSON.parse(readFileSync(join(h, ".claude", "open-asks.json"), "utf8")).next;

test("a thread's Next: message records its rows and every wake lists them with the thread link until owned", () => {
  const h = home();
  const ctx = onWake(h, wake(T1, "Next: PF-1840 (behaviour harness first), PF-1841 device gate"));
  assert.deepEqual(nextOf(h).map((n) => n.rows), [["PF-1840", "PF-1841"]]);
  assert.match(ctx, /NEXT STEPS FROM THREADS \(1\)/);
  assert.ok(ctx.includes(`(#${T1})`));
  assert.match(ctx, /start_thread/);
  assert.match(onWake(h, wake(T2, "unrelated")), /PF-1840, PF-1841/, "listed again on a later wake");
});

test("the coordinator's turn is held until a thread is started or messaged naming each row, then the step is gone", () => {
  const h = home();
  onWake(h, wake(T1, "Next: PF-1840, PF-1841"));
  const held = onStop(h, [user("<wake/>"), called("mcp__hearthbot__post_message", { text: "Its review is done. The new board plan will fold its fix order in." })]);
  assert.equal(held?.decision, "block", "a promise in prose is not an owner");
  assert.match(held.reason, /DISC-488/);
  assert.match(held.reason, /PF-1840, PF-1841/);
  assert.equal(onStop(h, [user("<wake/>")], 0, true), null, "held at most once per stop");
  onPost(h, "mcp__hearthbot__start_thread", { title: "Build the behaviour harness", instructions: "Skills: test-first\nRow PF-1840: behaviour harness." });
  assert.deepEqual(nextOf(h).map((n) => n.rows), [["PF-1841"]]);
  const still = onStop(h, [user("<wake/>")]);
  assert.match(still.reason, /N1: PF-1841 from/, "only the unowned row is left to start");
  assert.equal(onStop(h, [user("<wake/>"), called("mcp__hearthbot__message_thread", { thread_id: "cmsg_x", text: "Take PF-1841 next, after the harness." })]), null);
  assert.deepEqual(nextOf(h), []);
});

test("a row id inside a longer id is not an owner; a Next: with no row id, a person's words and none record nothing", () => {
  const h = home();
  onWake(h, wake(T1, "Next: PF-18"));
  onPost(h, "mcp__hearthbot__start_thread", { instructions: "PF-1840 and PF-18a" });
  assert.deepEqual(nextOf(h).map((n) => n.rows), [["PF-18"]]);
  const h2 = home();
  assert.equal(onWake(h2, wake(T1, "Next: none (the goal is met)")), "");
  assert.equal(onWake(h2, wake(T1, "Next: PF-1", "human")), "");
  const s2 = JSON.parse(readFileSync(join(h2, ".claude", "open-asks.json"), "utf8"));
  assert.deepEqual([s2.next ?? [], Object.keys(s2.named)], [[], [T1]], "none names the thread (DISC-492) but records no step");
});

test("a thread started for a row before its Next: arrives already owns it; close <id> drops a step that cannot start", () => {
  const h = home();
  onPost(h, "mcp__hearthbot__start_thread", { instructions: "PF-1840 behaviour harness" });
  onWake(h, wake(T1, "Next: PF-1840, PF-1841"));
  assert.deepEqual(nextOf(h).map((n) => n.rows), [["PF-1841"]]);
  const id = nextOf(h)[0].id;
  assert.match(id, /^N\d+$/);
  const bare = spawnSync(process.execPath, [hook, "close", id], { env: env(h), encoding: "utf8" });
  assert.equal(bare.status, 1, "a next step needs its why");
  assert.match(bare.stderr, /one-line why/);
  assert.equal(nextOf(h).length, 1);
  spawnSync(process.execPath, [hook, "close", id, "over", "the", "look-thread", "cap;", "row", "stays", "in", "the", "backlog"], { env: env(h), encoding: "utf8" });
  assert.deepEqual(nextOf(h), []);
  assert.match(JSON.parse(readFileSync(join(h, ".claude", "open-asks.json"), "utf8")).whys[0].why, /look-thread cap/);
  assert.equal(onWake(h, wake(T1, "Next: PF-1840, PF-1841")), "", "the same delivery cannot reopen it");
  assert.equal(onStop(h, [user("<wake/>")]), null);
});

test("an open ask and an unowned next step are held together in one stop", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: go for the release?"));
  onWake(h, wake(T2, "Next: DISC-490"));
  const held = onStop(h, [user("<wake/>")]);
  assert.match(held.reason, /DISC-488[\s\S]*DISC-490[\s\S]*DISC-458/);
});

// Review round 1 (#352) ambers.
test("a message back to the finishing thread itself ('PF-1840 noted') is not an owner; another thread is", () => {
  const h = home();
  onWake(h, wake(T1, "Next: PF-1840"));
  onPost(h, "mcp__hearthbot__message_thread", { thread_id: T1, text: "PF-1840 noted, thanks." });
  assert.deepEqual(nextOf(h).map((n) => n.rows), [["PF-1840"]]);
  onPost(h, "mcp__hearthbot__message_thread", { thread_id: T2, text: "Take PF-1840 next." });
  assert.deepEqual(nextOf(h), []);
});

test("Next: and For Jarrad: in one message are both kept, in either order; ids in parentheses and Next: none are not rows", () => {
  const h = home();
  onWake(h, wake(T1, "Next: PF-1840 (after DISC-488 ships), PF-1841\nFor Jarrad: which blur do you want under overlays? https://x"));
  assert.deepEqual(nextOf(h).map((n) => n.rows), [["PF-1840", "PF-1841"]]);
  assert.match(ledger(h)[0].text, /which blur/);
  const h2 = home();
  onWake(h2, wake(T2, "For Jarrad: go for the release?\nNext: DISC-490"));
  assert.deepEqual(nextOf(h2).map((n) => n.rows), [["DISC-490"]]);
  assert.equal(ledger(h2)[0].text, "go for the release?");
  const h3 = home();
  assert.equal(onWake(h3, wake(T1, "Next: none (UTF-8 fix landed in PF-12; nothing follows)")), "");
});

// DISC-492: the coordinator resolving another thread that never named its next steps is held once, per thread.
const onResolve = (h, input, mins) => { const r = spawnSync(process.execPath, [hook, "resolve"], { input: JSON.stringify({ tool_name: "mcp__hearthbot__set_thread_resolved", tool_input: input }), env: env(h, mins), encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null; };

test("DISC-492: resolving a thread that never sent Next: is held once, then goes through", () => {
  const h = home();
  const out = onResolve(h, { thread_id: T1, resolved: true });
  assert.equal(out.permissionDecision, "deny");
  assert.match(out.permissionDecisionReason, /never named its next steps/);
  assert.ok(out.permissionDecisionReason.includes(`#${T1}`));
  assert.equal(onResolve(h, { thread_id: T1, resolved: true }, 1), null, "second resolve of the same thread passes");
  assert.equal(onResolve(h, { thread_id: T2, resolved: true }, 2)?.permissionDecision, "deny", "another thread gets its own hold");
});

test("DISC-492: a thread that sent Next: rows or Next: none resolves with no hold", () => {
  const h = home();
  onWake(h, wake(T1, "Next: none (the audit found nothing to fix)"));
  assert.equal(onResolve(h, { thread_id: T1, resolved: true }, 1), null);
  onWake(h, wake(T2, "Next: PF-1840"), 2);
  assert.equal(onResolve(h, { thread_id: T2, resolved: true }, 3), null);
});

test("DISC-492: a thread's own resolve (no thread_id) and an unresolve are never held", () => {
  const h = home();
  assert.equal(onResolve(h, { resolved: true }), null);
  assert.equal(onResolve(h, { thread_id: T1, resolved: false }), null);
});

test("DISC-492: recording named threads keeps the next-step reasons already stored", () => {
  const h = home();
  onWake(h, wake(T1, "Next: PF-1840"));
  const r = spawnSync(process.execPath, [hook, "close", "N1", "Portfolio's row, its coordinator starts it"], { env: env(h, 1), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  onWake(h, wake(T2, "Next: none (nothing left)"), 2);
  const s = JSON.parse(readFileSync(join(h, ".claude", "open-asks.json"), "utf8"));
  assert.equal(s.whys?.[0]?.id, "N1", "a later save kept whys");
  assert.ok(s.named[T1] && s.named[T2]);
});
