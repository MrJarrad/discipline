// Operator 2 Dec 2026: no ask or link announced before the link exists; never send him into a thread for a link.
// Run: node --test hooks/bin/unready-ask-gate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { verdict } from "./unready-ask-gate.mjs";

const gate = join(dirname(fileURLToPath(import.meta.url)), "unready-ask-gate.mjs");
const send = (text) => verdict({ text });

test("the Portfolio phrases are held", () => {
  assert.ok(send("Needs you: A look check of the landing and controls is waiting on you. I’ll send the preview link as soon as it’s ready."));
  assert.ok(send("The preview passed, but I can’t post links from here. The link is in the glow thread."));
  assert.ok(send("I'll send the link once the preview is ready."));
  assert.ok(send("One look call is waiting on you."));
});

test("a message carrying the link passes, and so does ordinary status", () => {
  assert.equal(send("A look check is waiting on you: [Open preview](https://example.workers.dev)."), null);
  assert.equal(send("The BTTF lag goal is open: Home misses 3.4 points more frames with Time Circuits on."), null);
  assert.equal(send("Preview ready: https://preview.jarrad.design/x"), null);
});

test("text is read at any depth of the tool input (cards)", () => {
  assert.ok(verdict({ question: "ok?", options: [{ label: "A", consequence: "I'll send the link later" }] }));
});

test("hook output is a deny; a crash passes", () => {
  const out = execFileSync(process.execPath, [gate], { input: JSON.stringify({ tool_input: { text: "waiting on you" } }), encoding: "utf8" });
  assert.equal(JSON.parse(out).hookSpecificOutput.permissionDecision, "deny");
  assert.equal(execFileSync(process.execPath, [gate], { input: "not json", encoding: "utf8" }), "");
});
