// DISC-439: a thread logs its job, model and outcome on the Model Routing page before it resolves.
// Run: node --test hooks/bin/routing-log-gate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PAGE, RUNS } from "./routing-log-gate.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const gate = join(here, "routing-log-gate.mjs");
const dir = mkdtempSync(join(tmpdir(), "rlg-"));
let n = 0;
const use = (name, id, input) => ({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] } });
const res = (id, text, is_error = false) => ({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error, content: [{ type: "text", text }] }] } });
const row = { date: "2026-12-01", project: "Discipline", thread: "t", job: "build", model: "sonnet", outcome: "first-time", movedTo: "", note: "" };
const run = (lines, resolved = true) => {
  const p = join(dir, `t${n++}.jsonl`);
  writeFileSync(p, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const out = execFileSync(process.execPath, [gate], { input: JSON.stringify({ tool_name: "mcp__hearthbot__set_thread_resolved", tool_input: { resolved }, transcript_path: p }), encoding: "utf8" });
  return out.trim() ? JSON.parse(out).hookSpecificOutput : { permissionDecision: "allow" };
};

test("no row: the first resolve is held with the row's shape", () => {
  const r = run([]);
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /data\/routing\/runs/);
  assert.ok(r.permissionDecisionReason.includes(PAGE));
});
test("a set on the runs collection clears it", () => {
  assert.equal(run([use("ArtifactData", "a", { action: "set", url: PAGE, collection: RUNS, doc_id: "2026-12-01-x", data: row }), res("a", "ok")]).permissionDecision, "allow");
});
test("a batch holding a runs write clears it", () => {
  assert.equal(run([use("ArtifactData", "a", { action: "batch", url: PAGE, writes: [{ op: "set", collection: RUNS, doc_id: "d", data: row }] }), res("a", "ok")]).permissionDecision, "allow");
});
test("a write that errored, a delete, or another collection or page does not count", () => {
  assert.equal(run([use("ArtifactData", "a", { action: "set", url: PAGE, collection: RUNS, doc_id: "d", data: row }), res("a", "refused", true)]).permissionDecision, "deny");
  assert.equal(run([use("ArtifactData", "a", { action: "batch", url: PAGE, writes: [{ op: "delete", collection: RUNS, doc_id: "d" }] }), res("a", "ok")]).permissionDecision, "deny");
  assert.equal(run([use("ArtifactData", "a", { action: "set", url: PAGE, collection: "cards", doc_id: "d", data: row }), res("a", "ok")]).permissionDecision, "deny");
  assert.equal(run([use("ArtifactData", "a", { action: "set", url: "https://claude.ai/artifact/other", collection: RUNS, doc_id: "d", data: row }), res("a", "ok")]).permissionDecision, "deny");
});
test("a second resolve after a hold goes through", () => {
  const held = run([]).permissionDecisionReason;
  assert.equal(run([use("mcp__hearthbot__set_thread_resolved", "r", { resolved: true }), res("r", held, true)]).permissionDecision, "allow");
});
test("the gate's tag in another tool's result (a Read of this file) is not a hold", () => {
  assert.equal(run([use("Read", "x", { file_path: "routing-log-gate.mjs" }), res("x", "routing-log-gate: log this thread")]).permissionDecision, "deny");
});
test("unresolving and unreadable input pass", () => {
  assert.equal(run([], false).permissionDecision, "allow");
  const out = execFileSync(process.execPath, [gate], { input: "not json", encoding: "utf8" });
  assert.equal(out.trim(), "");
});
test("hooks.json runs the gate on set_thread_resolved, and the reference names the same page", () => {
  const hooks = JSON.parse(readFileSync(join(here, "..", "hooks.json"), "utf8")).hooks.PreToolUse;
  assert.ok(hooks.some((h) => h.matcher === "mcp__hearthbot__set_thread_resolved" && h.hooks.some((x) => x.command.includes("routing-log-gate.mjs"))));
  const ref = readFileSync(join(here, "..", "..", "skills", "model-routing", "references", "OUTCOME-LOG.md"), "utf8");
  assert.ok(ref.includes(PAGE) && ref.includes(RUNS));
});
