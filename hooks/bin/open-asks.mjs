#!/usr/bin/env node
/* UserPromptSubmit + Stop — DISC-458 (operator 2026-12-06: "there's also things needed from me in threads that the coordinator is
   not making me aware of"; "it could be that it mentioned earlier in the thread and it's got lost in the history of the thread";
   "at a minimum the coordinator makes/keeps me aware of needs from threads, otherwise i constantly need to go through every
   thread"; "ideally the coordinator notes also links to the thread"). A Portfolio thread handed its Mac-time ask to the
   coordinator and it never reached him. Asks keep coming through the coordinator (his "yes", 6 Dec), now as a list it cannot lose:
     wake   a thread's message to the coordinator whose text starts "For Jarrad:" is recorded in ~/.claude/open-asks.json (every
            ask kept, each with an id A<n>); every wake while any is open lists them all, each with its thread link, so
            compaction or a long history cannot bury one.
     posted (PostToolUse on the post tools) a post carrying an ask's thread link marks it raised, from the call itself.
     stop   an ask not yet posted to him, or still open 24 hours after it was, holds the turn once until a post carries its
            thread link (#<thread ts>). When he answers, the coordinator forwards
            his answer to the thread and closes the ask.
     close <id>  closes one ask (its thread and sent time are remembered, so a repeated delivery cannot reopen it).
   Threads send the "For Jarrad:" message because plan-stop holds a turn that leaves a new wait on him unsent. A thread never
   receives such a message, so this is silent there. Any error -> silent exit 0.
   DISC-488 (operator 12 Dec: "questions for me are fine, but it just seems like it's not got a clear next step"; "to be clear,
   it's on the coordinator to ensure work doesn't stall"): a Portfolio audit finished with its fix order only in prose and no row,
   so nothing started it. A finishing thread now sends "Next: <row ids>" (plan-stop holds it until it does), and the same ledger
   keeps those rows for the coordinator:
     wake   a thread's "Next:" message records each row id it names as next step N<n>, listed every wake until owned.
     posted (PostToolUse on start_thread and message_thread) a call whose text names a row id gives that row its owner.
     stop   any next-step row with no owner holds the turn once: start its thread now (HARD-RULES 26(c)), or hand it to the
            thread already on that work, or, when it cannot start (his call, another project's, over the look cap), close it
            with a one-line why.
     resolve (PreToolUse on set_thread_resolved, DISC-492) resolving another thread that never sent a Next: part holds once. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { nextPart, nextRows } from "./plan-stop.mjs";

const FILE = () => join(homedir(), ".claude", "open-asks.json");
const DAY = 864e5;
const now = () => Number(process.env.DISCIPLINE_NOW_MS) || Date.now();
const state = () => { try { return JSON.parse(readFileSync(FILE(), "utf8")); } catch { return {}; } };
const read = () => state().asks || [];
const closed = () => state().closed || [];
const posts = () => state().posts || {};
const nexts = () => state().next || [];
const HOUR = 36e5;
/* Rows a start_thread or message_thread named in the last hour: a Next: that arrives after its thread was started is already owned. */
const owned = () => Object.fromEntries(Object.entries(state().owned || {}).filter(([, at]) => now() - at < HOUR));
const remember = (name, input) => { if (!OWNS.test(name || "") || name.endsWith("message_thread") && nexts().some((n) => n.ts === input?.thread_id)) return; const o = owned(); for (const r of strings(input).join("\n").match(ROWS) || []) o[r] = now(); try { writeFileSync(FILE(), JSON.stringify({ ...state(), owned: o }, null, 1)); } catch {} };
const save = (asks, done = closed(), seen = posts(), next = nexts()) => { mkdirSync(dirname(FILE()), { recursive: true }); const was = state(); writeFileSync(FILE(), JSON.stringify({ ...was, asks, closed: done.slice(-200), posts: seen, next, owned: was.owned || {}, last: Math.max(was.last || 0, ...asks.map((a) => Number(a.id.slice(1)))), lastNext: Math.max(was.lastNext || 0, ...next.map((n) => Number(n.id.slice(1)))) }, null, 1)); };
const nextId = (asks) => Math.max(state().last || 0, 0, ...asks.map((a) => Number(a.id.slice(1)))) + 1;
const decode = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const CLOSE = `node "${fileURLToPath(import.meta.url)}" close <ask id>`;
const RECENT = 10 * 6e4;
const ROWS = /\b[A-Z]{2,5}-\d+[a-z]?\b/g;
const OWNS = /^mcp__hearthbot__(start_thread|message_thread)$/;
const nextLine = (n) => `- ${n.id}: ${n.rows.join(", ")} from [its thread](#${n.ts}), named ${new Date(n.at).toISOString().slice(0, 16).replace("T", " ")} UTC: "${n.text.length > 160 ? `${n.text.slice(0, 157)}...` : n.text}"`;
const NEXT_DO = `Start a thread for each row now (start_thread whose instructions name the row id, on the model the routing table gives its job), or hand it to the thread already on that work (message_thread naming the row id); each row's owner is read from that call. A row that cannot start now (his call, another project's, over the look-thread cap) is closed with its one-line why: ${CLOSE.replace("<ask id>", "<N id> <why>")}. Nothing a thread names as next waits for a prompt (HARD-RULES 26(c)).`;
const due = (a, t) => !a.raisedAt || t - a.raisedAt >= DAY;
const line = (a, t = now()) => `- ${a.id}: [${a.text.length > 220 ? `${a.text.slice(0, 217)}...` : a.text}](#${a.ts}) since ${new Date(a.at).toISOString().slice(0, 16).replace("T", " ")} UTC${!a.raisedAt ? ", not yet posted to him" : due(a, t) ? ", posted over 24 hours ago and still open: post it again" : ""}`;

function wake(prompt) {
  const asks = read(), next = nexts(), t = now(), seen = { ...posts() }, named = { ...state().named };
  for (const th of String(prompt).matchAll(/<thread ts="([^"]+)"[^>]*>([\s\S]*?)<\/thread>/g))
    for (const m of th[2].matchAll(/<message\b([^>]*)>([\s\S]*?)<\/message>/g)) {
      if (!/\bfrom="sibling"/.test(m[1]) || !/\btrigger="true"/.test(m[1])) continue;
      const sent = m[1].match(/\bsent-at="([^"]+)"/)?.[1] || String(t);
      const body = decode(m[2]).trim(), nx = nextPart(body);
      if (nx !== null) named[th[1]] = t;
      if (nx !== null) {
        const mine = owned(), rows = nextRows(nx).filter((r) => !mine[r]);
        if (rows.length && !next.some((n) => n.ts === th[1] && n.sent === sent) && !closed().includes(`${th[1]}@${sent}`))
          next.push({ id: `N${Math.max(state().lastNext || 0, 0, ...next.map((n) => Number(n.id.slice(1)))) + 1}`, ts: th[1], sent, rows, text: nx, at: t });
      }
      /* A "For Jarrad:" line may share the message with a "Next:" line, before or after it. */
      const text = body.match(/^\s*For Jarrad:[ \t]*([\s\S]+?)(?=^\s*Next:|$(?![\s\S]))/m)?.[1]?.trim();
      if (!text || asks.some((a) => a.ts === th[1] && a.sent === sent) || closed().includes(`${th[1]}@${sent}`)) continue;
      /* DISC-464: the coordinator posts a thread's ask on its reply wake, seconds before the thread's "For Jarrad:" message arrives. A post
         that linked this thread within RECENT before the message was sent already raised it, unless the thread has another open ask (then
         the post may be that one's repeat, and the id decides). */
      const sentMs = Date.parse(sent) || t, at = seen[th[1]];
      const covered = at && at >= sentMs - RECENT && at <= t && !asks.some((a) => a.ts === th[1]);
      if (covered) delete seen[th[1]]; /* one post covers at most one ask */
      asks.push({ id: `A${nextId(asks)}`, ts: th[1], sent, text, at: t, raisedAt: covered ? at : null });
    }
  if (Object.values(named).includes(t)) try { mkdirSync(dirname(FILE()), { recursive: true }); writeFileSync(FILE(), JSON.stringify({ ...state(), named: recent(named) }, null, 1)); } catch {}
  if (!asks.length && !next.length) return;
  try { save(asks, closed(), seen, next); } catch {}
  const steps = next.length ? `NEXT STEPS FROM THREADS (${next.length}), each a row with no owner yet:\n${next.map(nextLine).join("\n")}\n${NEXT_DO}` : "";
  if (!asks.length) { process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: steps } })); return; }
  const ctx = (steps ? `${steps}\n\n` : "") + `OPEN ASKS FOR JARRAD (${asks.length}), from threads, oldest first; each stays here until he answers:\n${asks.map((a) => line(a, t)).join("\n")}\n` +
    (asks.some((a) => due(a, t)) ? `Post every one marked not yet posted or to post again now, in one project-chat message, one line each: the thread's own ask quoted as it wrote it (never reworded, widened or narrowed), the link he reviews from, and its thread link [<thread title>](#<thread ts>) (and its ask id where a thread has more than one open); a choice stays on the card in its thread, never re-hosted here (decision_ids), and a go is a plain question he answers in its thread, so its line ends "Answer in the thread" (only his words there can start a Mac session); keep each on the Status Board's review column with that link (OPERATOR-REPLIES § Asks). ` : `Each is already posted to him; nothing to post now. `) + `When he answers one, forward his answer to its thread with message_thread and his message attached, then close that ask: ${CLOSE}.`;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: ctx } }));
}

const strings = (v) => typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [];
const POSTS = /^mcp__hearthbot__(post_message|post_widget|post_thread_card|ask_decision|request_decision|edit_message)$/;
/* Marks each open ask a post names as raised: its thread link #<ts>, and its id where its thread has more than one open. */
function mark(asks, name, input, t) {
  if (!POSTS.test(name || "")) return false;
  const inp = strings(input).join("\n");
  let hit = false;
  for (const a of asks) if (inp.includes(`#${a.ts}`) && (asks.filter((x) => x.ts === a.ts).length === 1 || new RegExp(`(?<![A-Za-z0-9])${a.id}(?!\\d)`).test(inp))) { a.raisedAt = t; hit = true; }
  return hit;
}

/* DISC-488: a start_thread or message_thread call that names a next-step row gives it an owner; an item with every row owned is done. */
function own(next, name, input) {
  if (!OWNS.test(name || "")) return next;
  const inp = strings(input).join("\n");
  /* A message back to the thread that named the row ("PF-1840 noted") gives it no owner: that thread is finishing. */
  return next.map((n) => name.endsWith("message_thread") && input?.thread_id === n.ts ? n : ({ ...n, rows: n.rows.filter((r) => !new RegExp(`(?<![A-Za-z0-9-])${r}(?![0-9a-z])`).test(inp)) })).filter((n) => n.rows.length);
}

/* PostToolUse on the post tools (DISC-458 follow-up, 6 Dec): a cloud coordinator's transcript is not on its container's disk, so the
   post is recorded from the tool call itself, when it succeeds. */
function posted(input) {
  const asks = read(), t = now(), next = own(nexts(), input.tool_name, input.tool_input);
  mkdirSync(dirname(FILE()), { recursive: true });
  remember(input.tool_name, input.tool_input);
  if (asks.length) mark(asks, input.tool_name, input.tool_input, t);
  /* Every post's thread links are remembered for an hour, so an ask that arrives after its post is not called unposted (DISC-464). */
  const seen = Object.fromEntries(Object.entries(posts()).filter(([, at]) => t - at < 6e4 * 60));
  if (POSTS.test(input.tool_name || "")) for (const m of strings(input.tool_input).join("\n").matchAll(/#(cmsg_[A-Za-z0-9]+)/g)) seen[m[1]] = t;
  try { save(asks, closed(), seen, next); } catch {}
}

/* DISC-492 (DISC-488 review): plan-stop asks a thread for Next: only when its checklist goes all done or it resolves itself, so a
   thread that did neither reached the coordinator's resolve with its next steps unnamed. PreToolUse on the coordinator's
   set_thread_resolved for another thread (thread_id given) holds once, per thread, when that thread never sent a Next: part. */
const WEEK = 7 * DAY;
const recent = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, at]) => now() - at < WEEK));
function resolving(input) {
  const id = input.tool_input?.thread_id;
  if (!/^cmsg_/.test(id || "") || input.tool_input?.resolved === false || recent(state().named)[id]) return;
  const held = recent(state().held);
  if (held[id]) return;
  mkdirSync(dirname(FILE()), { recursive: true });
  writeFileSync(FILE(), JSON.stringify({ ...state(), held: { ...held, [id]: now() } }, null, 1));
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason:
    `Resolve check (DISC-492, HARD-RULES 26(c)): [this thread](#${id}) never named its next steps (no "Next: <row ids>" or "Next: none (<why>)" reached you). Read its last replies (read_thread) before resolving it. For each next step its result calls for, start a thread now (start_thread whose instructions name the step, or the row id where one exists), or hand it to the thread already on that work; a step that is his call goes to him once. When it calls for none, resolve again: this check holds once per thread.` } }));
}

function stop(input) {
  const asks = read();
  let next = nexts();
  if (!asks.length && !next.length) return;
  const t = now(), turn = [];
  let raw = "";
  try { raw = input.transcript_path ? readFileSync(input.transcript_path, "utf8") : ""; } catch {}
  for (const line of raw.split("\n")) {
    if (!line) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    const c = Array.isArray(e.message?.content) ? e.message.content : [];
    if (e.type === "user" && !e.isMeta && !c.some((b) => b?.type === "tool_result")) turn.length = 0;
    else if (e.type === "assistant") for (const b of c) if (b?.type === "tool_use") turn.push(b);
  }
  for (const b of turn) { mark(asks, b.name, b.input, t); next = own(next, b.name, b.input); remember(b.name, b.input); }
  try { save(asks, closed(), posts(), next); } catch {}
  const open = asks.filter((a) => due(a, t));
  if ((!open.length && !next.length) || input.stop_hook_active) return;
  const steps = next.length ? `Stop check (DISC-488): threads named these next steps and nothing owns them yet:\n${next.map(nextLine).join("\n")}\n${NEXT_DO} This check holds the turn once.` : "";
  if (!open.length) { process.stdout.write(JSON.stringify({ decision: "block", reason: steps })); return; }
  process.stdout.write(JSON.stringify({ decision: "block", reason: (steps ? `${steps}\n\n` : "") +
    `Stop check (DISC-458): these asks from threads are not in front of Jarrad (not yet posted, or still open 24 hours after they were):\n${open.map((a) => line(a, t)).join("\n")}\n` +
    `Post them now in one project-chat message, one line each, quoting the thread's own ask (its first Check line, never reworded, widened or narrowed), the link he reviews from, and its thread link [<thread title>](#<thread ts>) (a choice stays on the card in its thread, never re-hosted here; a go's line ends "Answer in the thread"), and put each on the Status Board. If one is already answered, forward his answer to its thread with his message attached, then run ${CLOSE}. This check holds the turn once.` }));
}

if (process.argv[1]?.endsWith("open-asks.mjs")) {
  try {
    const mode = process.argv[2];
    if (mode === "close") {
      const id = process.argv[3], why = process.argv.slice(4).join(" ").trim(), all = read(), gone = all.filter((a) => a.id === id), ng = nexts().filter((n) => n.id === id);
      /* A next step closes only with its why, kept with it (DISC-488 review): what stops it starting is a record, never silence. */
      if (ng.length && why.length < 3) { process.stderr.write(`open-asks: ${id} is a next step; close it with its one-line why: close ${id} <why>\n`); process.exitCode = 1; }
      else {
        save(all.filter((a) => a.id !== id), [...closed(), ...gone.map((a) => `${a.ts}@${a.sent}`), ...ng.map((n) => `${n.ts}@${n.sent}`)], Object.fromEntries(Object.entries(posts()).filter(([ts]) => !gone.some((a) => a.ts === ts))), nexts().filter((n) => n.id !== id));
        if (ng.length) try { writeFileSync(FILE(), JSON.stringify({ ...state(), whys: [...(state().whys || []), ...ng.map((n) => ({ id, rows: n.rows, ts: n.ts, why, at: now() }))].slice(-200) }, null, 1)); } catch {}
      }
    }
    else {
      const input = JSON.parse(readFileSync(0, "utf8"));
      if (mode === "wake") wake(input.prompt || ""); else if (mode === "stop") stop(input); else if (mode === "posted") posted(input); else if (mode === "resolve") resolving(input);
    }
  } catch { /* silent */ }
}
