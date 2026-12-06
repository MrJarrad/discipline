#!/usr/bin/env node
/* UserPromptSubmit + Stop — DISC-458 (operator 2026-12-06: "there's also things needed from me in threads that the coordinator is
   not making me aware of"; "it could be that it mentioned earlier in the thread and it's got lost in the history of the thread";
   "at a minimum the coordinator makes/keeps me aware of needs from threads, otherwise i constantly need to go through every
   thread"; "ideally the coordinator notes also links to the thread"). A Portfolio thread handed its Mac-time ask to the
   coordinator and it never reached him. Asks keep coming through the coordinator (his "yes", 6 Dec), now as a list it cannot lose:
     wake   a thread's message to the coordinator whose text starts "For Jarrad:" is recorded in ~/.claude/open-asks.json (one per
            thread, the newest replaces the older); every wake while any is open lists them all, each with its thread link, so
            compaction or a long history cannot bury one.
     stop   an ask not yet posted to him, or still open 24 hours after it was, holds the turn once until a post carries its
            thread link (#<thread ts>). His answer forwarded to the thread (message_thread with his message attached) closes it.
     close <ts>  closes one answered another way.
   Threads send the "For Jarrad:" message because plan-stop holds a turn that leaves a new wait on him unsent. A thread never
   receives such a message, so this is silent there. Any error -> silent exit 0. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FILE = () => join(homedir(), ".claude", "open-asks.json");
const DAY = 864e5;
const now = () => Number(process.env.DISCIPLINE_NOW_MS) || Date.now();
const read = () => { try { return JSON.parse(readFileSync(FILE(), "utf8")).asks || []; } catch { return []; } };
const save = (asks) => { mkdirSync(dirname(FILE()), { recursive: true }); writeFileSync(FILE(), JSON.stringify({ asks }, null, 1)); };
const decode = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const CLOSE = `node "${fileURLToPath(import.meta.url)}" close <thread ts>`;
const due = (a, t) => !a.raisedAt || t - a.raisedAt >= DAY;
const line = (a) => `- [${a.text.length > 220 ? `${a.text.slice(0, 217)}...` : a.text}](#${a.ts}) since ${new Date(a.at).toISOString().slice(0, 16).replace("T", " ")} UTC${a.raisedAt ? "" : ", not yet posted to him"}`;

function wake(prompt) {
  const asks = read(), t = now();
  for (const th of String(prompt).matchAll(/<thread ts="([^"]+)"[^>]*>([\s\S]*?)<\/thread>/g))
    for (const m of th[2].matchAll(/<message\b([^>]*)>([\s\S]*?)<\/message>/g)) {
      if (!/\bfrom="sibling"/.test(m[1])) continue;
      const text = decode(m[2]).trim().match(/^For Jarrad:\s*([\s\S]+)/)?.[1]?.trim();
      if (!text) continue;
      const i = asks.findIndex((a) => a.ts === th[1]);
      const ask = { ts: th[1], text, at: t, raisedAt: null };
      if (i >= 0) asks[i] = ask; else asks.push(ask);
    }
  if (!asks.length) return;
  save(asks);
  const ctx = `OPEN ASKS FOR JARRAD (${asks.length}), from threads, oldest first; each stays here until he answers:\n${asks.map(line).join("\n")}\n` +
    `Post every one marked not yet posted to him now, in one project-chat message, each as a plain question with the link he acts on and its thread link [<thread title>](#<thread ts>); keep each on the Status Board's review column with that link (OPERATOR-REPLIES § Asks). Forward his answer to the thread with message_thread and his message attached, which closes it here; one answered another way: ${CLOSE}.`;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: ctx } }));
}

const POSTS = /^mcp__hearthbot__(post_message|post_widget|post_thread_card|ask_decision|request_decision|edit_message)$/;
function stop(input) {
  let asks = read();
  if (!asks.length || !input.transcript_path) return;
  const t = now(), turn = [];
  for (const raw of readFileSync(input.transcript_path, "utf8").split("\n")) {
    if (!raw) continue;
    let e; try { e = JSON.parse(raw); } catch { continue; }
    const c = Array.isArray(e.message?.content) ? e.message.content : [];
    if (e.type === "user" && !c.some((b) => b?.type === "tool_result")) turn.length = 0;
    else if (e.type === "assistant") for (const b of c) if (b?.type === "tool_use") turn.push(b);
  }
  for (const b of turn) {
    const inp = JSON.stringify(b.input || {});
    if (POSTS.test(b.name)) for (const a of asks) if (inp.includes(`#${a.ts}`)) a.raisedAt = t;
    if (b.name === "mcp__hearthbot__message_thread" && (b.input?.context_message_ids || []).length) asks = asks.filter((a) => a.ts !== b.input.thread_id);
  }
  save(asks);
  const open = asks.filter((a) => due(a, t));
  if (!open.length || input.stop_hook_active) return;
  process.stdout.write(JSON.stringify({ decision: "block", reason:
    `Stop check (DISC-458): these asks from threads are not in front of Jarrad (not yet posted, or still open 24 hours after they were):\n${open.map(line).join("\n")}\n` +
    `Post them now in one project-chat message, each a plain question with the link he acts on and its thread link [<thread title>](#<thread ts>), and put each on the Status Board. If one is already answered, forward his answer to its thread with his message attached, or run ${CLOSE}. This check holds the turn once.` }));
}

if (process.argv[1]?.endsWith("open-asks.mjs")) {
  try {
    const mode = process.argv[2];
    if (mode === "close") { save(read().filter((a) => a.ts !== process.argv[3])); }
    else {
      const input = JSON.parse(readFileSync(0, "utf8"));
      if (mode === "wake") wake(input.prompt || ""); else if (mode === "stop") stop(input);
    }
  } catch { /* silent */ }
}
