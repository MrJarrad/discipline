// DISC-511: a Remote Control session starts on a message Jarrad typed in its thread.
// DISC-519: in auto mode it declares its changes, and a changing session starts on his answer to the thread's question.
// Run: node --test hooks/bin/rc-go-gate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { verdict } from "./rc-go-gate.mjs";

const gate = join(dirname(fileURLToPath(import.meta.url)), "rc-go-gate.mjs");
const user = (text) => JSON.stringify({ type: "user", message: { role: "user", content: text } });
const human = (id, body) => `<wake reason="mention"><project><thread ts="cmsg_T"><message trigger="true" from="human" trust="principal" author="Jarrad" id="${id}">${body}</message></thread></project></wake>`;
// The Tally case: his go reached the thread only as a coordinator relay quoting him.
const relay = `<coordinator-relay><relay from="coordinator" session="s"><cited author="user">yes go, deploy it</cited><note>Jarrad said go.</note></relay></coordinator-relay>`;
const tool = JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", content: "ok" }] } });
const jsonl = (...lines) => lines.join("\n");
const RO = "Changes: none. Read-only probe.";
const LIVE = "Changes: deploy the Worker to production.";
const ask = (text) => JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", name: "mcp__hearthbot__post_message", input: { text } }] } });

test("the Tally case: a start answering a forwarded go is refused, naming the fix", () => {
  const why = verdict({ instructions: RO }, jsonl(user(human("cmsg_A", "Build goals")), tool, user(relay)));
  assert.match(why, /^rc-go-gate: not started/);
  assert.match(why, /Ask the go in this thread/);
});

test("a start answering his own message in the thread passes", () => {
  assert.equal(verdict({ instructions: RO }, jsonl(user(relay), user(human("cmsg_B", "go")))), "ok");
});

test("a start naming his go by message_id passes, even from a relay turn", () => {
  assert.equal(verdict({ message_id: "cmsg_B", instructions: LIVE }, jsonl(ask("Go on the deploy?"), user(human("cmsg_B", "go, deploy it too")), user(relay))), "ok");
});

test("a message_id that is not his in this thread is held as unknown", () => {
  assert.equal(verdict({ message_id: "cmsg_Z", instructions: RO }, jsonl(user(human("cmsg_B", "go")), user(relay))), "unknown-id");
  const coordinatorMsg = `<wake><message trigger="true" from="coordinator" id="cmsg_C">go</message></wake>`;
  assert.equal(verdict({ message_id: "cmsg_C", instructions: RO }, jsonl(user(coordinatorMsg))), "unknown-id");
});

test("a transcript with no wake (not a project thread) passes", () => {
  assert.equal(verdict({}, jsonl(user("plain prompt"), tool)), "ok");
});

test("the hook denies the Tally case, holds an unknown id once, and passes silently otherwise", () => {
  const dir = mkdtempSync(join(tmpdir(), "rc-go-"));
  const tp = join(dir, "t.jsonl");
  writeFileSync(tp, jsonl(user(human("cmsg_A", "Build goals")), user(relay)));
  const env = { ...process.env, HOME: dir };
  const run = (tool_input) => execFileSync("node", [gate], { input: JSON.stringify({ session_id: "s1", transcript_path: tp, tool_input }), env }).toString();
  assert.match(JSON.parse(run({ instructions: RO })).hookSpecificOutput.permissionDecision, /deny/);
  assert.equal(run({ message_id: "cmsg_A", instructions: RO }), "");
  assert.match(run({ message_id: "cmsg_A" }), /Changes: none/, "no declaration is denied");
  assert.match(run({ message_id: "cmsg_A", instructions: LIVE }), /his request, not his go/);
  assert.match(run({ message_id: "cmsg_Q", instructions: RO }), /held once/);
  assert.equal(run({ message_id: "cmsg_Q", instructions: RO }), "", "the same call again within the hour passes");
  assert.equal(execFileSync("node", [gate], { input: "{not json", env }).toString(), "", "a parse error passes");
});

test("auto mode: instructions that declare no changes are refused, naming the form", () => {
  const why = verdict({ message_id: "cmsg_B" }, jsonl(user(human("cmsg_B", "go"))));
  assert.match(why, /"Changes: none\."/);
});

test("auto mode: a changing session started on his request, not an answer to a question, is refused", () => {
  // The 14 Dec probe case: started on his opening question; harmless read-only, but the same start could have deployed.
  const t = jsonl(user(human("cmsg_R", "does anything in discipline need updating")), ask("I'll look into it."));
  assert.match(verdict({ message_id: "cmsg_R", instructions: LIVE }, t), /his request, not his go/);
  assert.equal(verdict({ message_id: "cmsg_R", instructions: RO }, t), "ok", "read-only on the same message passes");
});

test("auto mode: a changing session starts on his answer after the thread's question, by id or as the answered turn", () => {
  const t = jsonl(user(human("cmsg_R", "deploy tally")), ask("Go on: migrate, then the Worker deploy from the Mac?"), user(human("cmsg_G", "go")));
  assert.equal(verdict({ message_id: "cmsg_G", instructions: LIVE }, t), "ok");
  assert.equal(verdict({ instructions: LIVE }, t), "ok");
  assert.match(verdict({ message_id: "cmsg_R", instructions: LIVE }, t), /his request, not his go/, "the earlier request stays a request");
});

test("review round 1: an unknown id on a changing session is refused outright, never held then passed", () => {
  const t = jsonl(user(human("cmsg_B", "go")), user(relay));
  assert.match(verdict({ message_id: "cmsg_FAKE", instructions: LIVE }, t), /not a message Jarrad wrote/);
  assert.equal(verdict({ message_id: "cmsg_FAKE", instructions: RO }, t), "unknown-id");
});

test("review round 1: a ? inside a link is no question, and a stale question does not cover a later message", () => {
  const link = jsonl(ask("Started: https://claude.ai/x?thread=cmsg_1"), user(human("cmsg_D", "now deploy tally")));
  assert.match(verdict({ message_id: "cmsg_D", instructions: LIVE }, link), /his request, not his go/);
  const stale = jsonl(ask("Which colour, red or blue?"), user(human("cmsg_E", "blue")), user(human("cmsg_F", "also deploy it")));
  assert.match(verdict({ message_id: "cmsg_F", instructions: LIVE }, stale), /his request, not his go/);
  assert.equal(verdict({ message_id: "cmsg_E", instructions: LIVE }, stale), "ok", "his first answer after the question passes");
});

test("review round 2: the Changes line is the first line; only 'none' or 'none, read-only' is read-only", () => {
  const t = jsonl(user(human("cmsg_R", "check something")));
  assert.equal(verdict({ message_id: "cmsg_R", instructions: "Changes: none, read-only.\nProbe." }, t), "ok");
  assert.match(verdict({ message_id: "cmsg_R", instructions: "Changes: none, then deploy to production." }, t), /his request, not his go/);
  assert.match(verdict({ message_id: "cmsg_R", instructions: "Deploy the Worker to production.\nChanges: none." }, t), /"Changes: none\."/);
});

test("review round 2: a ? in a markdown link target is no question", () => {
  const t = jsonl(ask("Started: [the thread](/x?thread=cmsg_1)"), user(human("cmsg_D", "now deploy")));
  assert.match(verdict({ message_id: "cmsg_D", instructions: LIVE }, t), /his request, not his go/);
});
