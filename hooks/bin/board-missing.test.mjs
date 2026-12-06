// A project with no Status Board is told to get one (6 Dec 2026: Canvas and Capture had none).
// Run: node --test hooks/bin/board-missing.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { notice, boardState } from "./board-missing.mjs";

const REG = `| Project | Board | Comment task | State |
|---|---|---|---|
| Squish | https://claude.ai/artifact/HzfdEgUf2B6r61bYq4oWVV | \`trig_x\` | ok |
| Portfolio (was JHD) | https://claude.ai/artifact/PXwH1ESzVjhRrwZLMFCsfN | \`trig_y\` | ok |
| Capture | not created | none | later |
| Canvas | not created | none | later |
`;
const wake = (name, extra = "") => `<wake reason="mention"><project id="chan_x" name="${name}" type="project"><thread ts="c1"><message trigger="true" from="human">hi</message></thread></project>${extra}</wake>`;
const run = (p) => notice(wake(p), { registry: "/r", exists: () => true, read: () => REG });

test("states: link is have; 'not created' and absent rows are missing", () => {
  assert.equal(boardState(REG, "Squish"), "have");
  assert.equal(boardState(REG, "Portfolio"), "have");
  assert.equal(boardState(REG, "Canvas"), "missing");
  assert.equal(boardState(REG, "Ideas"), "missing");
  assert.equal(boardState("", "Canvas"), null);
});
test("a project without a board gets the start-a-thread notice; one with a board gets nothing", () => {
  assert.match(run("Canvas"), /NO STATUS BOARD for Canvas[\s\S]*Create Status Board/);
  assert.equal(run("Squish"), "");
});
test("a thread session is not told, and an unreadable registry is silent", () => {
  assert.equal(notice(wake("Canvas", "<system-note>You are the session for this thread.</system-note>"), { registry: "/r", exists: () => true, read: () => REG }), "");
  assert.equal(notice(wake("Canvas"), { registry: "/r", exists: () => false }), "");
});
