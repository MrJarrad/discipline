#!/usr/bin/env node
/* PreToolUse (mcp__hearthbot__set_thread_resolved) — DISC-439 (operator 2026-12-01: model routing should show "if we're
   actually using the right models for the right work"; "a weekly update, we'd likely have 100s of threads over a week").
   A thread resolving (resolved: true) first logs one row to the Model Routing page: an ArtifactData set, update or batch
   on the page below whose collection is `data/routing/runs`, that did not come back as an error. With no such write in
   the thread, the first resolve is held with the row's shape (skills/model-routing/references/OUTCOME-LOG.md). A second
   resolve goes through, so a thread that cannot reach the page is never stuck; unresolving, and a read or parse error,
   pass silently (fail open: holding a resolve costs more than a missing row, and the weekly review counts the gaps). */
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const PAGE = "https://claude.ai/artifact/CHZxPikx482p3JehJTR2uC";
export const RUNS = "data/routing/runs";
const PAGE_ID = PAGE.split("/").pop();
const TAG = "routing-log-gate:";

const parts = (e) => (Array.isArray(e?.message?.content) ? e.message.content : []);
const isLogWrite = (name, input) => {
  if (!/(^|__)ArtifactData$/.test(name || "") || !String(input?.url || "").includes(PAGE_ID)) return false;
  if (["set", "update"].includes(input.action)) return input.collection === RUNS;
  if (input.action === "batch") return (input.writes || []).some((w) => w?.collection === RUNS && w.op !== "delete");
  return false;
};
const text = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => x?.text || "").join("\n") : "");

/** { logged, heldBefore } from the thread's transcript lines. */
export function scan(lines) {
  const writes = new Set(), resolves = new Set();
  let logged = false, heldBefore = false;
  for (const line of lines) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    for (const p of parts(e)) {
      if (p?.type === "tool_use" && isLogWrite(p.name, p.input)) writes.add(p.id);
      if (p?.type === "tool_use" && /set_thread_resolved$/.test(p.name || "")) resolves.add(p.id);
      if (p?.type === "tool_result") {
        if (writes.has(p.tool_use_id) && !p.is_error) logged = true;
        if (resolves.has(p.tool_use_id) && text(p.content).includes(TAG)) heldBefore = true;
      }
    }
  }
  return { logged, heldBefore };
}

export const reason = () =>
  `${TAG} log this thread on the Model Routing page before it resolves (one row; skills/model-routing/references/OUTCOME-LOG.md). ` +
  `ArtifactData set, url ${PAGE}, collection ${RUNS}, doc_id <YYYY-MM-DD>-<thread id>, data {date, project, thread, job, model, outcome, movedTo, note}: ` +
  `job is build|fix|debug|review|design-call|copy|research|docs|architecture|ops; model is haiku|sonnet|opus|fable (the one this thread ran on); ` +
  `outcome is first-time|redo|escalated; movedTo the bigger model when escalated, else ""; note one plain sentence or "". ` +
  `Then resolve again. If the page cannot be reached, resolve again and the thread closes without a row.`;

function run() {
  try {
    const input = JSON.parse(readFileSync(0, "utf8") || "{}");
    if (input.tool_input?.resolved !== true || !input.transcript_path) process.exit(0);
    const { logged, heldBefore } = scan(readFileSync(input.transcript_path, "utf8").split("\n"));
    if (logged || heldBefore) process.exit(0);
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason() } }));
  } catch {
    /* fail open */
  }
  process.exit(0);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
