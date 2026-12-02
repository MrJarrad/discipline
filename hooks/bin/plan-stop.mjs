#!/usr/bin/env node
/* Stop — DISC-437 (operator 2026-12-01: "i feel like we also need to just keep things moving ... even with blockers or
   dependencies"; "is a shceduled check the best approach"; ruling 2026-12-01-keep-work-moving-past-blockers, HARD-RULES 26(e)).
   A thread's live plan is its progress checklist (the latest mcp__hearthbot__update_progress_checklist call). A turn may end
   only when every step on it is in a true state:
     ✓ done;
     ✱ running: a background Agent, Bash or Workflow is still running (launched in any turn, no final task-notification
       yet), or a helper session, Remote Control session, scheduled wake, PR subscription or trigger was started since the
       earlier of this turn's start and the checklist's last update, OR the line names what it waits on;
     ○ not started: the line names what it waits on.
   "Names what it waits on" is a parenthesis `(blocked by X)`, `(waiting on X)` or `(waiting for X)` whose X is a real
   thing: his answer, a review, PR 771's merge, the Mac job. Vague reasons ("to see", "later", "tbd", "nothing") do not
   count. A step with no named blocker is started now, or the thread forks around it (HARD-RULES 26(e)).
   This is the event-driven half of the watchdog: the coordinator reading every checklist on each wake is the second half,
   and the hourly idle check is only the backstop for a thread that died mid-turn.
   Every project: it needs no vault, so it blocks wherever a checklist exists, cloud included (the DISC-351 warn-only
   default is for checks that read the vault). Held at most once (stop_hook_active -> allow). No checklist, a thread
   resolved this turn, a wrapped session, a cloud helper (marker file), or a read or parse error -> silent exit 0. */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const CHECKLIST = "mcp__hearthbot__update_progress_checklist";
// Waits that end on their own schedule (a helper, a wake, a PR watch, a trigger, a Remote Control session): counted when
// launched since the earlier of this turn's start and the checklist's last update.
const WAIT = /^(mcp__claude-code-remote__(create_session|send_later|subscribe_pr_activity|create_trigger|fire_trigger)|mcp__hearthbot__start_remote_control)$/;
// Background jobs that report back (a background Agent or Bash, a Workflow): running from launch until a task-notification
// naming their tool-use id reports a final status, whichever turn they were launched in (review #307 round 1, red 1).
const FINISHED = /<status>(?:completed|failed|killed|stopped|cancelled|canceled|error)<\/status>/;
const TOOL_USE_ID = /<tool-use-id>([^<\s]+)<\/tool-use-id>/g;
const NAMED = /\((?:blocked by|waiting on|waiting for)\s+([^)]+)\)/i;
const VAGUE = /^(?:(?:to |and )?see\b.*|now|later|soon|tbd|tbc|nothing|n\/?a|it|this|that|something|more|a while|\?+)$/i;
const blocks = (c) => (Array.isArray(c) ? c : []);

export function named(line) {
  const m = line.match(NAMED);
  if (!m) return false;
  const what = m[1].trim().replace(/[.\s]+$/, "");
  return what.length > 2 && !VAGUE.test(what) && !/\bto see\b|\bwait and see\b/i.test(what);
}

export function steps(text) {
  return String(text || "").split("\n").map((l) => l.trim()).filter((l) => /^[✓✱○]/.test(l))
    .map((l) => ({ mark: l[0], line: l }));
}

/* Walk the transcript: the latest checklist (and where it was posted), this turn's start, background launches by position,
   a resolve this turn, the final text. */
export function readTranscript(text) {
  let pos = 0, turnStart = 0, checklist = null, checklistAt = -1, resolved = false, final = null;
  const launches = [], jobs = new Set();
  for (const raw of text.split("\n")) {
    if (!raw) continue;
    let e; try { e = JSON.parse(raw); } catch { continue; }
    pos++;
    const c = e.message?.content;
    if (e.type !== "assistant" && raw.includes("<task-notification>") && FINISHED.test(raw)) for (const m of raw.matchAll(TOOL_USE_ID)) jobs.delete(m[1]);
    if (e.type === "user" && !e.isMeta && !blocks(c).some((b) => b?.type === "tool_result")) {
      turnStart = pos; resolved = false; final = null;
    } else if (e.type === "assistant") {
      for (const b of blocks(c)) {
        if (b?.type === "text" && b.text?.trim()) final = b.text;
        if (b?.type !== "tool_use") continue;
        const n = b.name || "", inp = b.input || {};
        if (n === CHECKLIST && typeof inp.text === "string") { checklist = inp.text; checklistAt = pos; }
        else if (n === "mcp__hearthbot__set_thread_resolved" && inp.resolved === true) resolved = true;
        else if (WAIT.test(n)) launches.push(pos);
        else if (n === "Workflow" || (n === "Agent" && inp.run_in_background !== false) || (n === "Bash" && inp.run_in_background === true)) jobs.add(b.id);
      }
    }
  }
  return { checklist, checklistAt, turnStart, launches, jobs: jobs.size, resolved, final };
}

export function check({ checklist, checklistAt, turnStart, launches, jobs = 0, resolved, final }) {
  if (!checklist || resolved || (final && /^This session is wrapped/.test(final.trim()))) return null;
  const since = Math.min(turnStart, checklistAt);
  const running = jobs > 0 || launches.some((p) => p >= since);
  const bad = steps(checklist).filter((s) => s.mark !== "✓" && !named(s.line) && !(s.mark === "✱" && running));
  if (!bad.length) return null;
  return "Stop check (DISC-437, HARD-RULES 26(e)): the thread is going quiet with steps on its checklist that are neither done, " +
    "nor running, nor blocked by a named thing:\n" + bad.map((s) => `  ${s.line}`).join("\n") +
    "\nIf it is already running, say so on the line, e.g. \"(waiting on the reviewer agent)\". Otherwise start each one now (or fork around what stops it: another route to the same outcome (never a stopgap), or a backlog row in the project that owns the problem, " +
    "then carry on), or rewrite the line to end \"(blocked by X)\" / \"(waiting on X)\" naming the real thing: his answer, a review, " +
    "a merge, a Mac job. \"Waiting to see\" is not a reason. A step that needs him goes on the board and to the coordinator " +
    "with the link he answers from. Then update the checklist. This check holds the turn once.";
}

function main() {
  let input; try { input = JSON.parse(readFileSync(0, "utf8")); } catch { return; }
  if (input.stop_hook_active || !input.transcript_path) return;
  if (process.env.CLAUDE_CODE_REMOTE === "true") { try { readFileSync(join(homedir(), ".claude", "helper-session")); return; } catch {} }
  let reason; try { reason = check(readTranscript(readFileSync(input.transcript_path, "utf8"))); } catch { return; }
  if (reason) process.stdout.write(JSON.stringify({ decision: "block", reason }));
}

if (process.argv[1]?.endsWith("plan-stop.mjs")) main();
