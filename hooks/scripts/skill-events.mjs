#!/usr/bin/env node
/* skill-events (DISC-542): a local receiver for Claude Code's OpenTelemetry log events, for Mac sessions. It keeps only the skill
   and plugin events (skill_activated, plugin_loaded) and only their session, prompt, skill, plugin and trigger fields, appending
   one line each to ~/.claude/skill-events.jsonl. Every event also carries the user's email, account and organisation ids; none of
   those are ever written. The usage rows join this log by session id: a skill with no skill_activated line in a session whose
   plugin_loaded line is there did not trigger, against a skill in a plugin that never loaded (ground truth the hook logs cannot give).
   Run: node hooks/scripts/skill-events.mjs serve   (port 4318, the OTLP default). The Mac settings env block needs
     CLAUDE_CODE_ENABLE_TELEMETRY=1 OTEL_LOGS_EXPORTER=otlp OTEL_EXPORTER_OTLP_PROTOCOL=http/json
     OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318 OTEL_LOG_TOOL_NAMES=1
   and NO_PROXY gets 127.0.0.1 appended, never replaced (replacing it broke API access, 18 Dec 2026). */
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/* attribute name -> key in the kept row, per event */
const KEEP = {
  skill_activated: { "prompt.id": "prompt", "skill.name": "skill", "skill.source": "source", invocation_trigger: "trigger", "plugin.name": "plugin" },
  plugin_loaded: { "plugin.name": "plugin", "marketplace.name": "marketplace", enabled_via: "enabledVia", has_hooks: "hasHooks", has_mcp: "hasMcp", skill_path_count: "skillPaths" },
};
const val = (v) => v?.stringValue ?? v?.intValue ?? v?.boolValue;

export function skillEvents(body) {
  const rows = [];
  for (const rl of body?.resourceLogs ?? []) for (const sl of rl.scopeLogs ?? []) for (const r of sl.logRecords ?? []) {
    const a = Object.fromEntries((r.attributes ?? []).map((x) => [x.key, val(x.value)]));
    const keep = KEEP[a["event.name"]];
    if (!keep) continue;
    const row = { t: a["event.timestamp"], event: a["event.name"], session: a["session.id"] };
    for (const [from, to] of Object.entries(keep)) if (a[from] !== undefined) row[to] = typeof a[from] === "string" && /^\d+$/.test(a[from]) ? Number(a[from]) : a[from];
    rows.push(row);
  }
  return rows;
}

export const LOG = () => process.env.DISCIPLINE_SKILL_EVENTS_LOG || join(homedir(), ".claude", "skill-events.jsonl");

export function serve({ port = 4318, log = LOG() } = {}) {
  return new Promise((ok) => {
    const srv = createServer((req, res) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => {
        try { for (const row of skillEvents(JSON.parse(data))) appendFileSync(log, JSON.stringify(row) + "\n"); } catch { /* a bad body or log never stops the receiver */ }
        res.writeHead(200, { "content-type": "application/json" }).end("{}");
      });
    });
    srv.listen(port, "127.0.0.1", () => ok(srv));
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1] && process.argv[2] === "serve") await serve();
