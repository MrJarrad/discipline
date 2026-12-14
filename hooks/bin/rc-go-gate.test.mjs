// DISC-511: a Remote Control session starts on a message Jarrad typed in its thread.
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

test("the Tally case: a start answering a forwarded go is refused, naming the fix", () => {
  const why = verdict({}, jsonl(user(human("cmsg_A", "Build goals")), tool, user(relay)));
  assert.match(why, /^rc-go-gate: not started/);
  assert.match(why, /Ask the go in this thread/);
});

test("a start answering his own message in the thread passes", () => {
  assert.equal(verdict({}, jsonl(user(relay), user(human("cmsg_B", "go")))), "ok");
});

test("a start naming his go by message_id passes, even from a relay turn", () => {
  assert.equal(verdict({ message_id: "cmsg_B" }, jsonl(user(human("cmsg_B", "go, deploy it too")), user(relay))), "ok");
});

test("a message_id that is not his in this thread is held as unknown", () => {
  assert.equal(verdict({ message_id: "cmsg_Z" }, jsonl(user(human("cmsg_B", "go")), user(relay))), "unknown-id");
  const coordinatorMsg = `<wake><message trigger="true" from="coordinator" id="cmsg_C">go</message></wake>`;
  assert.equal(verdict({ message_id: "cmsg_C" }, jsonl(user(coordinatorMsg))), "unknown-id");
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
  assert.match(JSON.parse(run({})).hookSpecificOutput.permissionDecision, /deny/);
  assert.equal(run({ message_id: "cmsg_A" }), "");
  assert.match(run({ message_id: "cmsg_Q" }), /held once/);
  assert.equal(run({ message_id: "cmsg_Q" }), "", "the same call again within the hour passes");
  assert.equal(execFileSync("node", [gate], { input: "{not json", env }).toString(), "", "a parse error passes");
});
