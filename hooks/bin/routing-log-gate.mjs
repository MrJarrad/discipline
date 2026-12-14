#!/usr/bin/env node
/* PreToolUse (mcp__hearthbot__set_thread_resolved) — DISC-439, rebuilt by DISC-462 (operator 2026-12-06: his "yes" to recording
   each run's cost automatically and working out each outcome from facts; the first 398 rows were self-reported, 390 said
   first-time, a reviewer's merge: no never counted, and none since 1 Dec carried a cost).
   A thread resolving (resolved: true) first writes one row to the Model Routing page. This hook works out every fact in that
   row itself (hooks/scripts/lib/routing-facts.mjs: project, thread, model and its path, cost, outcome from model moves and
   review verdicts, the PRs it opened, the PRs whose lines they change and the PRs their bodies name, the PRs it cleared as a reviewer, the operator's message
   count, the session) and holds the resolve with the exact row to write; the thread
   adds only its job and a note, and a build or fix whose PRs change UI files is held until it says design-build (DISC-474).
   A row is accepted only when its facts match what the hook works out; a row of the thread's own making is held with the right values. Never stuck: after two holds the resolve goes through, and unresolving, a missing
   transcript or any error pass silently (fail open: the weekly review counts the gaps). */
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { transcriptFacts, prFacts, outcomeOf, jobOf, family } from "../scripts/lib/routing-facts.mjs";

export const PAGE = "https://claude.ai/artifact/CHZxPikx482p3JehJTR2uC";
export const RUNS = "data/routing/runs";
export const JOBS = ["build", "design-build", "fix", "debug", "review", "design-call", "copy", "research", "docs", "architecture", "ops"];
const PAGE_ID = PAGE.split("/").pop();
const PAGE_UUID = "5b64bc1e-60f0-42c9-b499-a4750fb0c777";
const TAG = "routing-log-gate:";
/* follows is written from the hold but never compared: a trace the deadline cut short may come out longer on the next run. */
const FACTS = ["project", "projectId", "model", "outcome", "movedTo", "prs", "refs", "cleared", "caught", "gates"];
const same = (a, b) => JSON.stringify(a ?? "") === JSON.stringify(b ?? "");

const parts = (e) => (Array.isArray(e?.message?.content) ? e.message.content : []);
const onPage = (s) => [PAGE_ID, PAGE_UUID].some((id) => String(s || "").includes(id));
/* The runs rows a write sets: ArtifactData (set, update, batch) or the artifacts db_write tool (ops with paths). */
export function logRows(name, input) {
  if (/(^|__)ArtifactData$/.test(name || "") && onPage(input?.url)) {
    if (["set", "update"].includes(input.action) && input.collection === RUNS) return [input.data || {}];
    if (input.action === "batch") return (input.writes || []).filter((w) => w?.collection === RUNS && w.op !== "delete").map((w) => w.data || {});
  }
  if (/db_write$/.test(name || "") && onPage(input?.slug))
    return (input.ops || []).filter((o) => String(o?.path || "").startsWith(`${RUNS}/`) && o.op !== "delete").map((o) => o.data || {});
  return [];
}
const text = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => x?.text || "").join("\n") : "");

/* { row, holds } from the thread's transcript lines: the last runs row written without an error, and how many resolves were held. */
export function scan(lines) {
  const writes = new Map(), resolves = new Set();
  let row = null, holds = 0;
  for (const line of lines) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    for (const p of parts(e)) {
      if (p?.type === "tool_use") {
        const rows = logRows(p.name, p.input);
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

/* The row's facts as this hook works them out. */
export function expected(facts, reviews, date, session) {
  const { outcome, movedTo } = outcomeOf(facts, reviews);
  return { date, project: facts.project, projectId: facts.projectId || "", thread: facts.thread, model: facts.model, models: facts.models, outcome, movedTo,
    costUsd: facts.costUsd, reviewNos: reviews.nos, caught: reviews.caught || 0, reviewsUnread: reviews.unread, prs: reviews.own || [], refs: reviews.refs || [],
    follows: reviews.follows || [], cleared: reviews.cleared || [], asks: facts.asks, gates: facts.gates || 0, session, source: "facts", ...(reviews.ui ? { ui: true } : {}) };
}

/* What is wrong with a written row, or "" when its facts match. Cost may have grown a little since the hold. */
export function mismatch(row, want) {
  if (!row) return "no row was written";
  const off = FACTS.filter((k) => !same(row[k], want[k]));
  if (!JOBS.includes(row.job)) off.push("job");
  else if (jobOf(row.job, want) !== row.job) off.push(`job (its pull requests change UI files, so a ${row.job} is ${jobOf(row.job, want)})`);
  const c = Number(row.costUsd);
  if (!(c >= want.costUsd * 0.8 - 0.05 && c <= want.costUsd + 0.01)) off.push("costUsd");
  return off.length ? `the written row's ${off.join(", ")} differ from the facts` : "";
}

export const reason = (want, docId, why) => {
  const { ui, ...fields } = want;
  const data = JSON.stringify({ ...fields, job: "<job>", note: "<note>" });
  return `${TAG} ${why}. Log this thread on the Model Routing page, then resolve again (skills/model-routing/references/OUTCOME-LOG.md). ` +
    `Write exactly this row, changing only job and note: mcp__claude-artifacts__db_write slug CHZxPikx482p3JehJTR2uC, ops [{op: "set", path: "${RUNS}/${docId}", data: ${data}}] ` +
    `(or ArtifactData set, url ${PAGE}, collection ${RUNS}, doc_id ${docId}, the same data). ` +
    `job is one of ${JOBS.join("|")}: what this thread mainly did${ui ? " (its pull requests change UI files, so a build or fix is design-build)" : ""}; note is one plain sentence on anything the facts do not show, or "". ` +
    `Every other field is worked out from this thread's transcript and its pull requests' review verdicts: copy them as given. If the page cannot be reached, resolve again.`;
};

const gh = (args) => execFileSync("gh", args, { encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "ignore"] });

function run() {
  try {
    const input = JSON.parse(readFileSync(0, "utf8") || "{}");
    if (input.tool_input?.resolved !== true || !input.transcript_path) process.exit(0);
    const { row, holds } = scan(readFileSync(input.transcript_path, "utf8").split("\n"));
    if (holds >= 2) process.exit(0);
    const facts = transcriptFacts(input.transcript_path);
    /* A cloud coordinator keeps no transcript on disk; since Claude Code 2.1.345 the hook input itself names the model (DISC-482). */
    const live = family(input.model?.id ?? input.model?.display_name ?? input.model);
    if (!facts.model && live) { facts.model = live; facts.models = [live]; }
    if (!facts.model) process.exit(0);
    const date = new Date(Number(process.env.DISCIPLINE_NOW_MS) || Date.now()).toISOString().slice(0, 10);
    const want = expected(facts, prFacts(facts.prLinks, gh, facts.threadId, Date.now, facts), date, process.env.CLAUDE_CODE_REMOTE_SESSION_ID || "");
    const why = mismatch(row, want);
    if (!why) process.exit(0);
    const docId = `${date}-${facts.threadId || input.session_id || "thread"}`;
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason(want, docId, why) } }));
  } catch {
    /* fail open */
  }
  process.exit(0);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
