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
  assert.equal(send("Preview ready: https://preview.jarrad.design/x"), null);
  assert.equal(send("The gate run is going on PR 313; I merge once it's ready."), null);
  assert.equal(send("No open asks. Two threads are building."), null);
});

test("the ask words are reserved: with no link they are held in any sentence, whatever surrounds them", () => {
  for (const t of ["Nothing is waiting on you.", "Waiting on you: nothing.", "**Waiting on you:** nothing.", "Hero look is waiting on you, nothing else is.", "Hero look needs you: nothing else is open.",
    "Building: nothing\nWaiting on you: the hero look", "The hero look is\nwaiting on you - nothing else is open.", "Blocked on you: no one else can approve the hero look.",
    "Waiting on you: nothing but the hero look.", "| Waiting on you | nothing |", "I need you to look at the hero.", "Pending your review.", "Needs your input."])
    assert.ok(send(t), t);
});

test("quotes, strike-through, drafts and card options are not asks", () => {
  assert.equal(send("The gate holds the phrase \"I can't post links\" and `waiting on you` when no link is present."), null);
  assert.equal(send("~~A look is waiting on you~~ [Edit: the link is up: https://x.dev]"), null);
  assert.equal(send("> I can't post links from here\nThat is the line the gate holds."), null);
  assert.equal(send("The phrase 'I can't post links from here' is held by the gate."), null);
  assert.equal(verdict({ widget: "message_compose_v1", text: "Hi Sam, I'll send the link on Friday." }), null);
  assert.equal(verdict({ question: "Scope?", options: [{ label: "A", consequence: "waiting on you for the next step" }] }), null);
});

test("every match counts, and a link elsewhere in the input clears the ask", () => {
  assert.ok(send("Needs you: nothing on glow. Hero look is waiting on you."));
  assert.ok(send("Nothing is waiting on you for glow. I'll send the hero preview link once it's ready."));
  assert.equal(send("I'll open a new thread for the preview link gate fix: https://example.dev/pr/1"), null);
  assert.ok(send("I can't post links from here: https://example.dev/x"));
  assert.equal(verdict({ text: "Hero spacing look is waiting on you.", blocks: [{ url: "https://preview.jarrad.design/x" }] }), null);
});

test("line breaks, double and non-breaking spaces do not hide an ask; the reason names the words held", () => {
  for (const t of ["Hero look is waiting\non you.", "Hero look is waiting  on you.", "Hero look is waiting\u00a0on you.", "Hero look needs you - nothing else is open."]) assert.ok(send(t), t);
  assert.match(send("The hero look is waiting on you."), /"waiting on you"/);
});

test("a decision card's question is its own ask; the same words in a message body are held", () => {
  assert.equal(verdict({ question: "Hero scope needs your call", options: [{ label: "A", consequence: "go" }] }), null);
  assert.ok(verdict({ text: "Hero scope needs your call" }));
  assert.ok(verdict({ question: "I'll send the link once it's ready", options: [] }));
  assert.ok(verdict({ question: "Hero look is waiting on you", options: [{ label: "Approve", consequence: "ship" }] }), "a look card with no preview link is held");
  assert.ok(verdict({ question: "The new preview needs your call", options: [] }));
  assert.equal(verdict({ question: "The Capture build needs your laptop for 20 minutes", options: [] }), null, "a build or page is not a look");
  assert.equal(verdict({ question: "Hero look is waiting on you", options: [], text: "[Open preview](https://preview.jarrad.design/x)" }), null);
});

test("a thread link alone does not clear \"waiting on you\"", () => {
  assert.ok(send("A look is waiting on you ([glow thread](#cmsg_01HP))."));
});

test("hook output is a deny; a crash or odd input passes", () => {
  const out = execFileSync(process.execPath, [gate], { input: JSON.stringify({ tool_input: { text: "waiting on you" } }), encoding: "utf8" });
  assert.equal(JSON.parse(out).hookSpecificOutput.permissionDecision, "deny");
  for (const input of ["not json", "{}", "null", "[]", '{"tool_input":5}']) assert.equal(execFileSync(process.execPath, [gate], { input, encoding: "utf8" }), "", input);
});

test("DISC-461: a post that re-hosts a thread's card (decision_ids) is refused, however well it is worded; a linked line is not", () => {
  const rehost = { text: "Preview ready in [Rebuild the portfolio](#cmsg_01HPX): [Open preview](https://preview.jarrad.design/404)", decision_ids: ["cmsg_01HPCARD"] };
  const why = verdict(rehost);
  assert.ok(why, "the screenshot's case: a thread's look card shown in the project chat");
  assert.match(why, /stays in its thread/);
  assert.match(why, /cmsg_01HPCARD/);
  assert.ok(verdict({ text: "", decision_id: "cmsg_01HPCARD" }), "the singular key too");
  assert.equal(verdict({ text: "404 board landing needs your look: [Open preview](https://preview.jarrad.design/404), in [Rebuild the portfolio](#cmsg_01HPX)", decision_ids: [] }), null, "an empty list re-hosts nothing");
  assert.equal(verdict({ text: "Release 1.240.0? [PR 330](https://github.com/MrJarrad/discipline/pull/330) Say yes to release." }), null, "a go stays a plain question");
  const out = execFileSync(process.execPath, [gate], { input: JSON.stringify({ tool_name: "mcp__hearthbot__post_message", tool_input: rehost }), encoding: "utf8" });
  assert.equal(JSON.parse(out).hookSpecificOutput.permissionDecision, "deny");
});

test("DISC-461 review: hooks.json runs the gate on every post and card tool", async () => {
  const { readFileSync } = await import("node:fs");
  const pre = JSON.parse(readFileSync(new URL("../hooks.json", import.meta.url), "utf8")).hooks.PreToolUse;
  for (const n of ["post_message", "post_widget", "post_thread_card", "ask_decision", "request_decision", "edit_message"])
    assert.ok(pre.some((h) => new RegExp(`^(?:${h.matcher})$`).test(`mcp__hearthbot__${n}`) && h.hooks.some((x) => x.command.includes("unready-ask-gate.mjs"))), n);
});
