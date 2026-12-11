// DISC-462: a coordinator starts every thread with an explicit model from the routing table.
// Run: node --test hooks/bin/thread-model-gate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const gate = join(here, "thread-model-gate.mjs");
const home = mkdtempSync(join(tmpdir(), "tmg-"));
const run = (tool_input, now = 1e12) => {
  const out = execFileSync(process.execPath, [gate], { input: JSON.stringify({ tool_name: "mcp__hearthbot__start_thread", tool_input }), encoding: "utf8", env: { ...process.env, HOME: home, DISCIPLINE_NOW_MS: String(now) } });
  return out.trim() ? JSON.parse(out).hookSpecificOutput : { permissionDecision: "allow" };
};

test("a start with a model word or id goes through", () => {
  for (const model of ["haiku", "sonnet", "opus", "fable", "claude-haiku-5-5"]) assert.equal(run({ title: "a", instructions: "x\nSkills: none", model }).permissionDecision, "allow");
});
test("a start with no model is held once with the table, then the same start goes through", () => {
  const r = run({ title: "Refresh mirror", instructions: "x\nSkills: none" });
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /haiku for mechanical work/);
  assert.match(r.permissionDecisionReason, /opus for motion and design builds/);
  assert.equal(run({ title: "Refresh mirror", instructions: "x\nSkills: none" }, 1e12 + 60e3).permissionDecision, "allow");
  assert.equal(run({ title: "Refresh mirror", instructions: "x\nSkills: none" }, 1e12 + 2 * 36e5).permissionDecision, "deny", "an hour later it is a new start");
});
test("a hold that cannot be remembered is not made", () => {
  const out = execFileSync(process.execPath, [gate], { input: JSON.stringify({ tool_name: "mcp__hearthbot__start_thread", tool_input: { title: "c", instructions: "x\nSkills: none" } }), encoding: "utf8", env: { ...process.env, HOME: "/dev/null" } });
  assert.equal(out.trim(), "");
});
test("the hold says a refused fable starts on opus", () => {
  assert.match(run({ title: "d", instructions: "x\nSkills: none" }).permissionDecisionReason, /If fable is refused, start it on opus/);
});
test("a word that is not a model is held", () => {
  assert.match(run({ title: "b", instructions: "x\nSkills: none", model: "big" }).permissionDecisionReason, /"big" is not a model word/);
});
test("DISC-470: a start with a model but no Skills line is held once, naming the skills for the work", () => {
  const r = run({ title: "Fix hover", instructions: "Fix the gallery hover band.", model: "opus" });
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /no "Skills:" line/);
  assert.match(r.permissionDecisionReason, /design-craft, markup-standard; anything that moves on screen: motion/);
  assert.doesNotMatch(r.permissionDecisionReason, /run on the project default/);
  assert.equal(run({ title: "Fix hover", instructions: "Fix the gallery hover band.", model: "opus" }, 1e12 + 60e3).permissionDecision, "allow", "held once");
});
test("DISC-470: a Skills line in any common form passes; a start missing both is held once naming both", () => {
  for (const line of ["Skills: motion, design-craft", "**Skills:** design-craft", "- Skills: none", "skills: merge-review", "Skills:\n- motion\n- design-craft", "## Skills\n- motion", "Skills to invoke for this work: motion"])
    assert.equal(run({ title: `s-${line}`, instructions: `Build it.\n${line}`, model: "opus" }).permissionDecision, "allow", line);
  assert.equal(run({ title: "e", instructions: "Build it.\nSkills:", model: "opus" }).permissionDecision, "deny", "an empty Skills line is not one");
  assert.equal(run({ title: "h", instructions: "## Skills\nmotion, design-craft", model: "opus" }).permissionDecision, "allow", "a heading over a plain line of names");
  assert.equal(run({ title: "h2", instructions: "## Skills: motion", model: "opus" }).permissionDecision, "allow", "a heading with the names on its line");
  assert.equal(run({ title: "f", instructions: "Build it.\nSkills matter a lot here.", model: "opus" }).permissionDecision, "deny", "a sentence starting with the word is not one");
  const r = run({ title: "both", instructions: "Build it." });
  assert.match(r.permissionDecisionReason, /run on the project default[\s\S]*Also, the instructions have no "Skills:" line/);
});
test("unreadable input passes", () => {
  assert.equal(execFileSync(process.execPath, [gate], { input: "nope", encoding: "utf8", env: { ...process.env, HOME: home } }).trim(), "");
});
test("hooks.json runs the gate on start_thread", () => {
  const hooks = JSON.parse(readFileSync(join(here, "..", "hooks.json"), "utf8")).hooks.PreToolUse;
  assert.ok(hooks.some((h) => h.matcher === "mcp__hearthbot__start_thread" && h.hooks.some((x) => x.command.includes("thread-model-gate.mjs"))));
});
