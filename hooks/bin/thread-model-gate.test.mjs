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
  for (const model of ["haiku", "sonnet", "opus", "fable", "claude-haiku-5-5"]) assert.equal(run({ title: "a", instructions: "x", model }).permissionDecision, "allow");
});
test("a start with no model is held once with the table, then the same start goes through", () => {
  const r = run({ title: "Refresh mirror", instructions: "x" });
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /haiku for mechanical work/);
  assert.match(r.permissionDecisionReason, /opus for motion and design builds/);
  assert.equal(run({ title: "Refresh mirror", instructions: "x" }, 1e12 + 60e3).permissionDecision, "allow");
  assert.equal(run({ title: "Refresh mirror", instructions: "x" }, 1e12 + 2 * 36e5).permissionDecision, "deny", "an hour later it is a new start");
});
test("a hold that cannot be remembered is not made", () => {
  const out = execFileSync(process.execPath, [gate], { input: JSON.stringify({ tool_name: "mcp__hearthbot__start_thread", tool_input: { title: "c", instructions: "x" } }), encoding: "utf8", env: { ...process.env, HOME: "/dev/null" } });
  assert.equal(out.trim(), "");
});
test("the hold says a refused fable starts on opus", () => {
  assert.match(run({ title: "d", instructions: "x" }).permissionDecisionReason, /If fable is refused, start it on opus/);
});
test("a word that is not a model is held", () => {
  assert.match(run({ title: "b", instructions: "x", model: "big" }).permissionDecisionReason, /"big" is not a model word/);
});
test("unreadable input passes", () => {
  assert.equal(execFileSync(process.execPath, [gate], { input: "nope", encoding: "utf8", env: { ...process.env, HOME: home } }).trim(), "");
});
test("hooks.json runs the gate on start_thread", () => {
  const hooks = JSON.parse(readFileSync(join(here, "..", "hooks.json"), "utf8")).hooks.PreToolUse;
  assert.ok(hooks.some((h) => h.matcher === "mcp__hearthbot__start_thread" && h.hooks.some((x) => x.command.includes("thread-model-gate.mjs"))));
});
