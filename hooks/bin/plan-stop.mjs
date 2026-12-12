#!/usr/bin/env node
/* Stop — DISC-437 (operator 2026-12-01: "i feel like we also need to just keep things moving ... even with blockers or
   dependencies"; "is a shceduled check the best approach"; ruling 2026-12-01-keep-work-moving-past-blockers, HARD-RULES 26(e)).
   A thread's live plan is its progress checklist (the latest mcp__hearthbot__update_progress_checklist call). A turn may end
   only when every step on it is in a true state:
     ✓ done;
     ✱ running: a background Agent, Bash or Workflow is still running (launched in any turn, no final task-notification
       yet), or a Remote Control session, scheduled wake, PR subscription or trigger was started since the earlier of this
       turn's start and the checklist's last update, OR the line ends with its wait;
     ○ not started: the line ends with its wait.
   The wait is read by key, never by wording: the line ends `(waiting on <word> …)` and <word> is one of WAITS. Anything
   else is refused with the list. A step with no wait is started now, or the thread forks around it (HARD-RULES 26(e)).
   This is the event-driven half of the watchdog: the coordinator reading every checklist on each wake is the second half,
   and the coordinator's Idle backstop wake (HARD-RULES 26(d)) is the backstop for any stall plan-stop and the wake check both miss.
   Every project: it needs no vault, so it blocks wherever a checklist exists, cloud included. Held at most once
   (stop_hook_active -> allow). No checklist, a thread resolved this turn, or a read or parse error -> silent exit 0.
   DISC-461 (operator 6 Dec: "just presenting me with something to make a decision without the context or the link to
   review"; "the best context is usually already in the thread"): a thread's card is answered in the thread, so a thread
   turn that posts a decision card also posts, in that turn and in either order, a message carrying an https link (the
   preview, PR or doc he reviews from) with what changed and why. Read by key (a post_message whose text has a link), never
   by wording. This check runs with or without a checklist.
   DISC-488 (operator 12 Dec, after a Portfolio audit thread finished with its fix order only in prose: "questions for me are fine,
   but it just seems like it's not got a clear next step"; "it's on the coordinator to ensure work doesn't stall"): a thread's
   finishing turn (its checklist all done, or it resolves) names its next steps to the coordinator by key. Either it sends
   message_coordinator "Next: <row ids>" (each a backlog row it filed or found, startable now; open-asks.mjs holds the
   coordinator's turn until each has a thread), or "Next: none (<why>)" when nothing follows. Read by key, never by
   wording: row ids, or the word none with a reason. Both go as a message, so the coordinator's resolve check (open-asks.mjs,
   DISC-492) sees every thread that named its steps; a checklist line alone never reached it. */
import { readFileSync } from "node:fs";

const CHECKLIST = "mcp__hearthbot__update_progress_checklist";
// Waits that end on their own schedule (a wake, a PR watch, a trigger, a Remote Control session): counted when
// launched since the earlier of this turn's start and the checklist's last update.
const WAIT = /^(mcp__claude-code-remote__(send_later|subscribe_pr_activity|create_trigger|fire_trigger)|mcp__hearthbot__start_remote_control)$/;
// Background jobs that report back (a background Agent or Bash, a Workflow): running from launch until a task-notification
// naming their tool-use id reports a final status, whichever turn they were launched in (review #307 round 1, red 1).
const FINISHED = /<status>(?:completed|failed|killed|stopped|cancelled|canceled|error)<\/status>/;
const ASYNC = /^\s*Async agent launched successfully/;
const TOOL_USE_ID = /<tool-use-id>([^<\s]+)<\/tool-use-id>/g;
// What an open step may wait on. The first word after "waiting on" is one of these; detail may follow it.
export const WAITS = ["review", "merge", "answer", "look", "go", "wake", "build", "thread"];
const WAIT_END = /\(waiting on ([a-z]+)(?=[\s),:;.])[^()]*\)\s*$/i;
const firstText = (c) => (typeof c === "string" ? c : Array.isArray(c) ? String(c.find((x) => typeof x?.text === "string")?.text ?? "") : "");
const blocks = (c) => (Array.isArray(c) ? c : []);
const LINK = /https:\/\/\S+/;
/* A Next: handoff counts when it names at least one row id, or says none with a reason. */
/* The Next: part of a message runs from a line starting "Next:" to a line starting "For Jarrad:" (either may come first); ids inside
   parentheses are detail ("after PF-1840"), never next steps. */
export const nextPart = (text) => { const m = /^\s*Next:[ \t]*([\s\S]*?)(?=^\s*For Jarrad:|$(?![\s\S]))/m.exec(String(text || "")); return m ? m[1].trim() : null; };
export const nextRows = (part) => /^none\b/i.test(part || "") ? [] : [...new Set(String(part || "").replace(/\([^()]*\)/g, " ").match(/\b[A-Z]{2,5}-\d+[a-z]?\b/g) || [])];
export const nextNamed = (text) => { const p = nextPart(text); return p !== null && (nextRows(p).length > 0 || /^none\b\W*\w{3,}/i.test(p)); };
const complete = (text) => { const s = steps(text); return s.length > 0 && s.every((x) => x.mark === "✓"); };

export function waitsOn(line) {
  const m = WAIT_END.exec(line);
  return Boolean(m) && WAITS.includes(m[1].toLowerCase());
}

export function steps(text) {
  return String(text || "").split("\n").map((l) => l.trim()).filter((l) => /^[✓✱○]/.test(l))
    .map((l) => ({ mark: l[0], line: l }));
}

/* Walk the transcript: the latest checklist (and where it was posted), this turn's start, background launches by position,
   a resolve this turn. */
export function readTranscript(text) {
  let pos = 0, turnStart = 0, checklist = null, checklistAt = -1, resolved = false, prior = null, asked = false, thread = false, cards = 0, linked = false;
  let finishedSince = -1, nextAt = -1;
  const launches = [], jobs = new Set(), agents = new Set();
  for (const raw of text.split("\n")) {
    if (!raw) continue;
    let e; try { e = JSON.parse(raw); } catch { continue; }
    pos++;
    const c = e.message?.content;
    /* An Agent call counts as running only when its result says it launched in the background; one that ran in the foreground
       returned its report inline and is over (DISC-438). A call with no result yet stays counted. */
    if (e.type === "user") for (const b of blocks(c)) if (b?.type === "tool_result" && agents.delete(b.tool_use_id) && !ASYNC.test(firstText(b.content))) jobs.delete(b.tool_use_id);
    if (e.type !== "assistant" && raw.includes("<task-notification>") && FINISHED.test(raw)) for (const m of raw.matchAll(TOOL_USE_ID)) jobs.delete(m[1]);
    if (e.type === "user" && typeof c === "string" && c.includes('<wake reason="spawn"')) thread = true;
    if (e.type === "user" && !e.isMeta && !blocks(c).some((b) => b?.type === "tool_result")) {
      turnStart = pos; resolved = false; prior = checklist; asked = false; cards = 0; linked = false;
    } else if (e.type === "assistant") {
      for (const b of blocks(c)) {
        if (b?.type !== "tool_use") continue;
        const n = b.name || "", inp = b.input || {};
        if (n === CHECKLIST && typeof inp.text === "string") {
          if (!complete(inp.text)) finishedSince = -1; else if (finishedSince < 0) finishedSince = turnStart;
          checklist = inp.text; checklistAt = pos;
        }
        else if (n === "mcp__hearthbot__set_thread_resolved" && inp.resolved === true) resolved = true;
        else if (n === "mcp__hearthbot__message_coordinator") { if (/^\s*For Jarrad:/m.test(inp.text || "")) asked = true; if (nextNamed(inp.text)) nextAt = pos; }
        else if (/^mcp__hearthbot__(request_decision|ask_decision|post_thread_card)$/.test(n)) cards++;
        else if (n === "mcp__hearthbot__post_message" && LINK.test(inp.text || "")) linked = true;
        else if (WAIT.test(n)) launches.push(pos);
        else if (n === "Workflow" || (n === "Agent" && inp.run_in_background !== false && agents.add(b.id)) || (n === "Bash" && inp.run_in_background === true)) jobs.add(b.id);
      }
    }
  }
  if (resolved && finishedSince < 0) finishedSince = checklist ? turnStart : 0; /* no checklist: a Next: sent in any earlier turn counts */
  return { checklist, checklistAt, turnStart, launches, jobs: jobs.size, resolved, prior, asked, thread, cards, linked, finishedSince, nextAt };
}

/* DISC-458: a wait on him is a go (only ever his), or an answer or look from him; the rest are agents' or machines'. Only a
   thread (its transcript opens with a spawn wake) sends asks; a coordinator posts its own. */
const HIS = /\(waiting on (go\b|(answer|look)\b[^()]*\b(from|by) (Jarrad|him)\b)/i;
export function check({ checklist, checklistAt, turnStart, launches, jobs = 0, resolved, prior = null, asked = false, thread = false, cards = 0, linked = false, finishedSince = -1, nextAt = -1 }) {
  const card = thread && cards && !linked ? "Stop check (DISC-461): this turn put a decision card in front of Jarrad with no message beside it carrying the link he reviews from. " +
    "Post it now in this thread with post_message: the review link ([Open preview](https://…)) first, then a numbered Check list (where to look, what to try, what right looks like), then one background line on what changed and why. " +
    "The card stays where it is, never reposted; he reads the two together here, and the coordinator's line in the project chat links to this thread. This check holds the turn once." : null;
  const rest = checkPlan({ checklist, checklistAt, turnStart, launches, jobs, resolved, prior, asked, thread }) ?? checkNext({ checklist, thread, finishedSince, nextAt });
  return card && rest ? `${card}\n\n${rest}` : card ?? rest;
}

/* DISC-488: a finishing thread turn names its next steps by key (see the header). */
function checkNext({ checklist, thread, finishedSince, nextAt }) {
  if (!thread || finishedSince < 0 || nextAt >= finishedSince) return null;
  return "Stop check (DISC-488, HARD-RULES 26(c)): this thread is finishing and has not named its next steps, so nothing owns what its result points to. " +
    "For each step the result calls for (a fix order, a follow-up build, a review of the work, a later phase), file a backlog row in the project that owns it if none exists (row-add.mjs --to backlog, Item cell ending Agent.), then send message_coordinator with text starting \"Next:\" and the row ids that can start now, e.g. \"Next: PF-1840 (behaviour harness first), PF-1841\". " +
    "A row that waits on another says so in its own text (\"after PF-1840\"), and the thread that closes PF-1840 names it in its own Next. A choice or go that is his goes as \"For Jarrad:\" as well, never instead (its own line or message). Another project's step is a row in its backlog, which its own coordinator picks up. " +
    "If the result truly calls for nothing more, send message_coordinator \"Next: none (<why>)\" instead. This check holds the turn once.";
}

function checkPlan({ checklist, checklistAt, turnStart, launches, jobs = 0, resolved, prior = null, asked = false, thread = false }) {
  if (!checklist || resolved) return null;
  const had = new Set(steps(prior).map((s) => s.line));
  const unsent = !thread || asked || checklistAt < turnStart ? [] : steps(checklist).filter((s) => s.mark !== "✓" && HIS.test(s.line) && !had.has(s.line));
  if (unsent.length) return "Stop check (DISC-458): these steps now wait on the operator, and nothing sent the ask to the coordinator's open-asks list this turn:\n" +
    unsent.map((s) => `  ${s.line}`).join("\n") +
    "\nSend it now with message_coordinator, its text starting \"For Jarrad:\" and then the ask in one plain line (what to look at first, as the Check list opens it, so the coordinator quotes it) with the link he acts on, sent only after checking the real state now and how the same step was done before (for a choice on this thread's decision card: what is needed, and the review link; the card itself stays here). The coordinator's open-asks hook records it, posts it to him linked to this thread, and keeps it listed until he answers. This check holds the turn once.";
  const since = Math.min(turnStart, checklistAt);
  const running = jobs > 0 || launches.some((p) => p >= since);
  const bad = steps(checklist).filter((s) => s.mark !== "✓" && !waitsOn(s.line) && !(s.mark === "✱" && running));
  if (!bad.length) return null;
  return "Stop check (DISC-437, HARD-RULES 26(e)): the thread is going quiet with steps on its checklist that are neither done, " +
    "nor running, nor waiting on a named thing:\n" + bad.map((s) => `  ${s.line}`).join("\n") +
    `\nStart each one now (or fork around what stops it: another route to the same outcome, never a stopgap, or a backlog row in the project that owns the problem, then carry on). ` +
    `If it is already running or cannot start yet, end the line "(waiting on <word> …)" where <word> is one of: ${WAITS.join(", ")}; say which one after the word, e.g. "(waiting on review of PR 12)", "(waiting on answer from Jarrad)", "(waiting on build by the reviewer agent)". ` +
    "No other ending counts. A step that needs him goes to the coordinator as a message starting \"For Jarrad:\" with the link he answers from. Then update the checklist. This check holds the turn once.";
}

function main() {
  let input; try { input = JSON.parse(readFileSync(0, "utf8")); } catch { return; }
  if (input.stop_hook_active || !input.transcript_path) return;
  let reason; try { reason = check(readTranscript(readFileSync(input.transcript_path, "utf8"))); } catch { return; }
  if (reason) process.stdout.write(JSON.stringify({ decision: "block", reason }));
}

if (process.argv[1]?.endsWith("plan-stop.mjs")) main();
