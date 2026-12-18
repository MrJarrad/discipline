// Mac skill-event log (DISC-542): keep only skill and plugin fields of Claude Code's OTLP log events.
// Run: node --test hooks/scripts/skill-events.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { skillEvents, serve } from "./skill-events.mjs";

const attrs = (o) => Object.entries(o).map(([key, v]) => ({ key, value: typeof v === "number" ? { intValue: v } : { stringValue: String(v) } }));
const rec = (event, a) => ({ body: { stringValue: `claude_code.${event}` }, attributes: attrs({
  "user.email": "someone@example.com", "user.account_id": "acct", "organization.id": "org", "user.id": "u", "ccr.session.id": "cse_1",
  "session.id": "s1", "event.name": event, "event.timestamp": "2026-12-18T19:03:56.039Z", ...a }) });
const body = (...records) => ({ resourceLogs: [{ scopeLogs: [{ logRecords: records }] }] });

test("a skill_activated event keeps session, prompt, skill, source, plugin and trigger, nothing identifying", () => {
  const [row] = skillEvents(body(rec("skill_activated", { "prompt.id": "p1", "skill.name": "exp:zed", "skill.source": "plugin", invocation_trigger: "claude-proactive", "plugin.name": "exp" })));
  assert.deepEqual(row, { t: "2026-12-18T19:03:56.039Z", event: "skill_activated", session: "s1", prompt: "p1", skill: "exp:zed", source: "plugin", trigger: "claude-proactive", plugin: "exp" });
  assert.doesNotMatch(JSON.stringify(row), /example\.com|acct|org|cse_1/);
});
test("a plugin_loaded event keeps the plugin, marketplace and how it was enabled", () => {
  const [row] = skillEvents(body(rec("plugin_loaded", { "plugin.name": "discipline", "marketplace.name": "discipline", enabled_via: "user-install", has_hooks: "true", skill_path_count: 40 })));
  assert.deepEqual(row, { t: "2026-12-18T19:03:56.039Z", event: "plugin_loaded", session: "s1", plugin: "discipline", marketplace: "discipline", enabledVia: "user-install", hasHooks: "true", skillPaths: 40 });
});
test("every other event (api requests, tool results) is dropped", () => {
  assert.deepEqual(skillEvents(body(rec("api_request", { model: "m" }), rec("tool_result", {}))), []);
  assert.deepEqual(skillEvents({}), []);
  assert.deepEqual(skillEvents(null), []);
});
test("the receiver appends kept rows to the log and answers every POST", async () => {
  const log = join(mkdtempSync(join(tmpdir(), "se-")), "skill-events.jsonl");
  const srv = await serve({ port: 0, log });
  const { port } = srv.address();
  const r = await fetch(`http://127.0.0.1:${port}/v1/logs`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(body(rec("skill_activated", { "skill.name": "discipline:quality" }), rec("api_request", {}))) });
  assert.equal(r.status, 200);
  srv.close();
  const lines = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].skill, "discipline:quality");
});
test("the receiver listens on this machine only", async () => {
  const srv = await serve({ port: 0, log: join(mkdtempSync(join(tmpdir(), "se-")), "l.jsonl") });
  assert.equal(srv.address().address, "127.0.0.1");
  srv.close();
});
