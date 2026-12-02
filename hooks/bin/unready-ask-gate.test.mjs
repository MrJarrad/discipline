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

test("close variants of the same phrases are held", () => {
  for (const t of ["I will send the link", "Ill send the link", "I'll send it as soon as it's ready", "Preview link to follow", "I'll drop the preview link", "I'll send over the link",
    "I can't post the link from here", "I can't share links", "Open the glow thread for the preview link", "You'll find the preview in the glow thread",
    "Needs you: a look check", "blocked on you", "awaiting your answer", "I'm not able to post links here, so open the thread and you'll see the preview",
    "Link coming once the deploy finishes", "I'll get you the link in a minute", "link to come", "Preview will follow", "Pending your review:", "Needs your call", "The build is not ready; a look is waiting on you"]) assert.ok(send(t), t);
});

test("a message carrying the link passes, and so does ordinary status", () => {
  assert.equal(send("A look check is waiting on you: [Open preview](https://example.workers.dev)."), null);
  assert.equal(send("The BTTF lag goal is open: Home misses 3.4 points more frames with Time Circuits on."), null);
  assert.equal(send("Preview ready: https://preview.jarrad.design/x"), null);
  assert.equal(send("The gate run is going on PR 313; I merge once it's ready."), null);
});

test("legitimate uses pass: negation, quotes, strike-through, drafts, cards' options", () => {
  assert.equal(send("Nothing is waiting on you. Two threads are building."), null);
  assert.equal(send("The gate holds the phrase \"I can't post links\" and `waiting on you` when no link is present."), null);
  assert.equal(send("~~A look is waiting on you~~ [Edit: the link is up: https://x.dev]"), null);
  assert.equal(verdict({ widget: "message_compose_v1", text: "Hi Sam, I'll send the link on Friday." }), null);
  assert.equal(verdict({ question: "Scope?", options: [{ label: "A", consequence: "waiting on you for the next step" }] }), null);
});

test("a link in a card block clears the ask; a digest slot with nothing in it passes", () => {
  assert.equal(verdict({ text: "Hero spacing look is waiting on you.", blocks: [{ url: "https://preview.jarrad.design/x" }] }), null);
  assert.equal(send("Needs you: nothing today."), null);
  assert.equal(send("Waiting on you: nothing."), null);
  assert.equal(send("Blocked on you - none."), null);
  for (const t of ["Hero look is waiting on you, nothing else is.", "Hero look is waiting on you; nothing else needs a decision.", "The hero look is waiting on you - nothing else is open.", "The hero look is waiting on you \u2014 no one else can make this call.", "Hero look is waiting on you: nothing has changed since yesterday.", "Footer is waiting on your look, nothing else."])
    assert.ok(send(t), `a mid-sentence "nothing" must not clear the ask: ${t}`);
});

test("a slot clears only at the start of its line: label forms pass, mid-sentence and wrapped forms are held", () => {
  for (const t of ["**Waiting on you:** nothing.", "**Needs you:** nothing today.", "1. Waiting on you: nothing", "- Waiting on you \u2013 nothing", "| Waiting on you | nothing |", "Building: glow check\nWaiting on you: nothing."])
    assert.equal(send(t), null, t);
  for (const t of ["Hero look needs you: nothing else is open.", "Waiting on you: nothing but the hero look.", "The hero look is\nwaiting on you - nothing else is open.", "Building: nothing\nWaiting on you: the hero look", "Hero look needs you: nothing else.", "Needs you: the hero look"])
    assert.ok(send(t), t);
});

test("every match counts, not the first; more legitimate forms pass", () => {
  assert.ok(send("Needs you: nothing on glow. Hero look is waiting on you."));
  assert.ok(send("Nothing is waiting on you for glow. I'll send the hero preview link once it's ready."));
  assert.equal(send("No asks are waiting on you."), null);
  assert.equal(send("The phrase 'I can't post links from here' is held by the gate."), null);
  assert.equal(send("> I can't post links from here\nThat is the line the gate holds."), null);
  assert.equal(send("I'll open a new thread for the preview link gate fix: https://example.dev/pr/1"), null);
  assert.ok(send("I can't post links from here: https://example.dev/x"));
});

test("a line starting with Nothing after a blank line does not clear an unpunctuated ask", () => {
  assert.ok(send("The hero look is waiting on you\n\nNothing else is open."));
});

test("a thread link alone does not clear \"waiting on you\"", () => {
  assert.ok(send("A look is waiting on you ([glow thread](#cmsg_01HP))."));
});

test("hook output is a deny; a crash or odd input passes", () => {
  const out = execFileSync(process.execPath, [gate], { input: JSON.stringify({ tool_input: { text: "waiting on you" } }), encoding: "utf8" });
  assert.equal(JSON.parse(out).hookSpecificOutput.permissionDecision, "deny");
  for (const input of ["not json", "{}", "null", "[]", '{"tool_input":5}']) assert.equal(execFileSync(process.execPath, [gate], { input, encoding: "utf8" }), "", input);
});
