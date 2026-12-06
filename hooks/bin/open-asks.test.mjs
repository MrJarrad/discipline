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

test("every wake keeps listing the open ask until his answer is forwarded to the thread, which closes it", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: go for Mac time?"));
  onStop(h, [user("w"), called("mcp__hearthbot__post_message", { text: `[t](#${T1})` })], 1);
  assert.ok(onWake(h, "<wake reason=\"mention\">hi</wake>", 30).includes(T1), "still listed (compaction safe)");
  onStop(h, [user("w"), called("mcp__hearthbot__message_thread", { thread_id: T1, text: "His answer.", context_message_ids: ["cmsg_his"] })], 31);
  assert.equal(ledger(h).length, 0);
  assert.equal(onWake(h, "<wake reason=\"mention\">hi</wake>", 32), "");
});

test("the close command removes an ask answered some other way", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: a?"));
  onWake(h, wake(T2, "For Jarrad: b?"));
  const r = spawnSync(process.execPath, [hook, "close", T1], { env: env(h), encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.deepEqual(ledger(h).map((a) => a.ts), [T2]);
});

test("a newer ask from the same thread replaces its older one; an ask still open after 24 hours is due again", () => {
  const h = home();
  onWake(h, wake(T1, "For Jarrad: first?"));
  onWake(h, wake(T1, "For Jarrad: second?"), 5);
  assert.deepEqual(ledger(h).map((a) => a.text), ["second?"]);
  onStop(h, [user("w"), called("mcp__hearthbot__post_message", { text: `[t](#${T1})` })], 6);
  assert.equal(onStop(h, [user("w")], 60 * 20), null);
  const due = onStop(h, [user("w")], 60 * 25);
  assert.equal(due?.decision, "block");
  assert.match(due.reason, /still open/);
});

test("hooks.json runs it on every UserPromptSubmit and Stop", () => {
  const j = JSON.parse(readFileSync(fileURLToPath(new URL("../hooks.json", import.meta.url)), "utf8"));
  assert.match(JSON.stringify(j.hooks.UserPromptSubmit), /open-asks\.mjs\\?" wake/);
  assert.match(JSON.stringify(j.hooks.Stop), /open-asks\.mjs\\?" stop/);
});
