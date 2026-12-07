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
   receives such a message, so this is silent there. Any error -> silent exit 0. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FILE = () => join(homedir(), ".claude", "open-asks.json");
const DAY = 864e5;
const now = () => Number(process.env.DISCIPLINE_NOW_MS) || Date.now();
const state = () => { try { return JSON.parse(readFileSync(FILE(), "utf8")); } catch { return {}; } };
const read = () => state().asks || [];
const closed = () => state().closed || [];
const posts = () => state().posts || {};
const save = (asks, done = closed(), seen = posts()) => { mkdirSync(dirname(FILE()), { recursive: true }); writeFileSync(FILE(), JSON.stringify({ asks, closed: done.slice(-200), posts: seen, last: Math.max(state().last || 0, ...asks.map((a) => Number(a.id.slice(1)))) }, null, 1)); };
const nextId = (asks) => Math.max(state().last || 0, 0, ...asks.map((a) => Number(a.id.slice(1)))) + 1;
const decode = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const CLOSE = `node "${fileURLToPath(import.meta.url)}" close <ask id>`;
const RECENT = 10 * 6e4;
const due = (a, t) => !a.raisedAt || t - a.raisedAt >= DAY;
const line = (a, t = now()) => `- ${a.id}: [${a.text.length > 220 ? `${a.text.slice(0, 217)}...` : a.text}](#${a.ts}) since ${new Date(a.at).toISOString().slice(0, 16).replace("T", " ")} UTC${!a.raisedAt ? ", not yet posted to him" : due(a, t) ? ", posted over 24 hours ago and still open: post it again" : ""}`;

function wake(prompt) {
  const asks = read(), t = now(), seen = { ...posts() };
  for (const th of String(prompt).matchAll(/<thread ts="([^"]+)"[^>]*>([\s\S]*?)<\/thread>/g))
    for (const m of th[2].matchAll(/<message\b([^>]*)>([\s\S]*?)<\/message>/g)) {
      if (!/\bfrom="sibling"/.test(m[1]) || !/\btrigger="true"/.test(m[1])) continue;
      const text = decode(m[2]).trim().match(/^For Jarrad:\s*([\s\S]+)/)?.[1]?.trim();
      const sent = m[1].match(/\bsent-at="([^"]+)"/)?.[1] || String(t);
      if (!text || asks.some((a) => a.ts === th[1] && a.sent === sent) || closed().includes(`${th[1]}@${sent}`)) continue;
      /* DISC-464: the coordinator posts a thread's ask on its reply wake, seconds before the thread's "For Jarrad:" message arrives. A post
         that linked this thread within RECENT before the message was sent already raised it, unless the thread has another open ask (then
         the post may be that one's repeat, and the id decides). */
      const sentMs = Date.parse(sent) || t, at = seen[th[1]];
      const covered = at && at >= sentMs - RECENT && at <= t && !asks.some((a) => a.ts === th[1]);
      if (covered) delete seen[th[1]]; /* one post covers at most one ask */
      asks.push({ id: `A${nextId(asks)}`, ts: th[1], sent, text, at: t, raisedAt: covered ? at : null });
    }
  if (!asks.length) return;
  try { save(asks, closed(), seen); } catch {}
  const ctx = `OPEN ASKS FOR JARRAD (${asks.length}), from threads, oldest first; each stays here until he answers:\n${asks.map((a) => line(a, t)).join("\n")}\n` +
    (asks.some((a) => due(a, t)) ? `Post every one marked not yet posted or to post again now, in one project-chat message, one line each: the thread's own ask quoted as it wrote it (never reworded, widened or narrowed), the link he reviews from, and its thread link [<thread title>](#<thread ts>) (and its ask id where a thread has more than one open); a choice stays on the card in its thread, never re-hosted here (decision_ids), and a go is a plain question he answers here; keep each on the Status Board's review column with that link (OPERATOR-REPLIES § Asks). ` : `Each is already posted to him; nothing to post now. `) + `When he answers one, forward his answer to its thread with message_thread and his message attached, then close that ask: ${CLOSE}.`;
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

/* PostToolUse on the post tools (DISC-458 follow-up, 6 Dec): a cloud coordinator's transcript is not on its container's disk, so the
   post is recorded from the tool call itself, when it succeeds. */
function posted(input) {
  const asks = read(), t = now();
  if (asks.length) mark(asks, input.tool_name, input.tool_input, t);
  /* Every post's thread links are remembered for an hour, so an ask that arrives after its post is not called unposted (DISC-464). */
  const seen = Object.fromEntries(Object.entries(posts()).filter(([, at]) => t - at < 6e4 * 60));
  if (POSTS.test(input.tool_name || "")) for (const m of strings(input.tool_input).join("\n").matchAll(/#(cmsg_[A-Za-z0-9]+)/g)) seen[m[1]] = t;
  try { save(asks, closed(), seen); } catch {}
}

function stop(input) {
  const asks = read();
  if (!asks.length) return;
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
  for (const b of turn) mark(asks, b.name, b.input, t);
  try { save(asks); } catch {}
  const open = asks.filter((a) => due(a, t));
  if (!open.length || input.stop_hook_active) return;
  process.stdout.write(JSON.stringify({ decision: "block", reason:
    `Stop check (DISC-458): these asks from threads are not in front of Jarrad (not yet posted, or still open 24 hours after they were):\n${open.map((a) => line(a, t)).join("\n")}\n` +
    `Post them now in one project-chat message, one line each, quoting the thread's own ask (its first Check line, never reworded, widened or narrowed), the link he reviews from, and its thread link [<thread title>](#<thread ts>) (a choice stays on the card in its thread, never re-hosted here), and put each on the Status Board. If one is already answered, forward his answer to its thread with his message attached, then run ${CLOSE}. This check holds the turn once.` }));
}

if (process.argv[1]?.endsWith("open-asks.mjs")) {
  try {
    const mode = process.argv[2];
    if (mode === "close") { const all = read(), gone = all.filter((a) => a.id === process.argv[3]); save(all.filter((a) => a.id !== process.argv[3]), [...closed(), ...gone.map((a) => `${a.ts}@${a.sent}`)], Object.fromEntries(Object.entries(posts()).filter(([ts]) => !gone.some((a) => a.ts === ts)))); }
    else {
      const input = JSON.parse(readFileSync(0, "utf8"));
      if (mode === "wake") wake(input.prompt || ""); else if (mode === "stop") stop(input); else if (mode === "posted") posted(input);
    }
  } catch { /* silent */ }
}
