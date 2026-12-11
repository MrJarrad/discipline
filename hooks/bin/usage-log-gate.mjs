#!/usr/bin/env node
/* PreToolUse (mcp__hearthbot__set_thread_resolved) — operator 2026-12-07 ("does the plugin, it's skills and hooks work
   dependably"; his pick "Yes, full plan" on the plan card). A thread resolving (resolved: true) first writes one row to the
   Discipline Dependability page: how it used Discipline and whether the plugin, its skills and its hooks fired when they should.
   Every field is worked out here from the thread's own transcript and the hook run log (hooks/scripts/lib/usage-facts.mjs); the
   thread only copies the row. It runs beside routing-log-gate, so one held resolve carries both rows. A written row is accepted
   when its session and skill and block counts match. Never stuck: after two holds the resolve goes through, and unresolving, a
   missing transcript or any error pass silently (fail open: the weekly review counts threads with no row). */
import { readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { usageFacts } from "../scripts/lib/usage-facts.mjs";
import { transcriptFacts } from "../scripts/lib/routing-facts.mjs";
import { LOG, OLD } from "./run-hook.mjs";

export const PAGE = "https://claude.ai/artifact/M8JsYagtUrnFr2x15fKLes";
export const PAGE_UUID = "a2fbfe46-b4b5-43e5-9da9-6a2b5eb9ec70";
export const ROWS = "data/usage/threads";
const PAGE_ID = PAGE.split("/").pop();
const TAG = "usage-log-gate:";
const sessionOf = (p) => basename(p, ".jsonl");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const parts = (e) => (Array.isArray(e?.message?.content) ? e.message.content : []);
const onPage = (s) => [PAGE_ID, PAGE_UUID].some((id) => String(s || "").includes(id));
const text = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => x?.text || "").join("\n") : "");

/* The usage rows a write sets: the artifacts db_write tool or ArtifactData. */
export function usageRows(name, input) {
  if (/db_write$/.test(name || "") && onPage(input?.slug))
    return (input.ops || []).filter((o) => String(o?.path || "").startsWith(`${ROWS}/`) && o.op !== "delete").map((o) => o.data || {});
  if (/(^|__)ArtifactData$/.test(name || "") && onPage(input?.url)) {
    if (["set", "update"].includes(input.action) && input.collection === ROWS) return [input.data || {}];
    if (input.action === "batch") return (input.writes || []).filter((w) => w?.collection === ROWS && w.op !== "delete").map((w) => w.data || {});
  }
  return [];
}

/* { row, holds }: the last usage row written without an error, and how many resolves this hook held. */
export function scan(lines) {
  const writes = new Map(), resolves = new Set();
  let row = null, holds = 0;
  for (const line of lines) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    for (const p of parts(e)) {
      if (p?.type === "tool_use") {
        const rows = usageRows(p.name, p.input);
        if (rows.length) writes.set(p.id, rows.at(-1));
        if (/set_thread_resolved$/.test(p.name || "")) resolves.add(p.id);
      }
      if (p?.type === "tool_result") {
        if (writes.has(p.tool_use_id) && !p.is_error) row = writes.get(p.tool_use_id);
        if (resolves.has(p.tool_use_id) && text(p.content).includes(TAG)) holds++;
      }
    }
  }
  return { row, holds };
}

/* The row as written to the page: the facts plus where the thread sits. */
export function expected(facts, { project, projectId = "", thread, threadId, date, remote }) {
  return { date, project, projectId, thread, threadId, remoteSession: remote, ...facts, source: "facts" };
}

export function mismatch(row, want) {
  if (!row) return "no row was written";
  const off = [];
  if (row.session !== want.session) off.push("session");
  if ((row.projectId || "") !== (want.projectId || "")) off.push("projectId");
  if ((row.skills || []).length !== want.skills.length) off.push("skills");
  if ((row.otherSkills || []).length !== (want.otherSkills || []).length) off.push("otherSkills");
  if ((row.catalog?.skills || []).length !== (want.catalog?.skills || []).length || (row.catalog?.hooks || []).length !== (want.catalog?.hooks || []).length) off.push("catalog");
  if ((row.blocks || []).length !== want.blocks.length) off.push("blocks");
  if (Boolean(row.plugin?.loaded) !== want.plugin.loaded) off.push("plugin");
  return off.length ? `the written row's ${off.join(", ")} differ from the facts` : "";
}

export const reason = (want, docId, why) =>
  `${TAG} ${why}. Log this thread on the Discipline Dependability page, then resolve again (skills/agent-ops/references/DEPENDABILITY.md). ` +
  `Write exactly this row, changing nothing: mcp__claude-artifacts__db_write slug ${PAGE_UUID}, ops [{op: "set", path: "${ROWS}/${docId}", data: ${JSON.stringify(want)}}] ` +
  `(or ArtifactData set, url ${PAGE}, collection ${ROWS}, doc_id ${docId}, the same data). ` +
  `Every field is worked out from this thread's transcript and the hook run log. If the page cannot be reached, resolve again.`;

/* Only this session's lines are parsed; the log is capped by run-hook's rotation. */
export function readLog(path, session = "") {
  try { return readFileSync(path, "utf8").split("\n").filter((l) => l && (!session || l.includes(session))).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
}

/* Where the thread sits, from the routing facts' own reading of the session context. The name is the one the project had
   when the thread started; the id stays when a project is renamed, so the page shows each id under its newest name. */
function placeOf(path) {
  const f = transcriptFacts(path);
  return { project: f.project, projectId: f.projectId, thread: f.thread, threadId: f.threadId };
}

function run() {
  try {
    const input = JSON.parse(readFileSync(0, "utf8") || "{}");
    if (input.tool_input?.resolved !== true || !input.transcript_path) return;
    const { row, holds } = scan(readFileSync(input.transcript_path, "utf8").split("\n"));
    if (holds >= 2) return;
    const facts = usageFacts(input.transcript_path, {
      hooksJson: JSON.parse(readFileSync(join(ROOT, "hooks", "hooks.json"), "utf8")), hookLog: [...readLog(OLD(LOG()), sessionOf(input.transcript_path)), ...readLog(LOG(), sessionOf(input.transcript_path))], pluginRoot: ROOT,
      now: Number(process.env.DISCIPLINE_NOW_MS) || Date.now(),
    });
    const date = facts.at.slice(0, 10);
    const place = placeOf(input.transcript_path);
    const want = expected(facts, { ...place, date, remote: process.env.CLAUDE_CODE_REMOTE_SESSION_ID || "" });
    const why = mismatch(row, want);
    if (!why) return;
    const docId = `${date}-${place.threadId || facts.session}`;
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason(want, docId, why) } }));
  } catch {
    /* fail open */
  }
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
