#!/usr/bin/env node
/* PreToolUse (messages to the operator) — operator 2 Dec 2026, Portfolio chat: a status reply said a look "is waiting on
   you" and "I'll send the preview link as soon as it's ready" with no link; a coordinator said "I can't post links from
   here" and sent him into a thread for it. An ask is only what he can act on now (OPERATOR-REPLIES § Asks).
   The ask words are RESERVED, not guessed at: "waiting on you", "needs you", "blocked on you", "awaiting your ...",
   "I'll send the link" and "can't post links" appear only in a message that carries an https link, i.e. in an ask that is
   ready. Everything else, a status with nothing open included, says "no open asks". No negation, slot or sentence logic:
   a gate that guesses at prose leaks (three review rounds on 1.232.0 added phrasings and still found more). Read in
   `text` and `question` only (the "waiting on you" words in `text` alone: a decision card's question is the ask in its fixed form, except a look card, whose question names a look or preview and carries its preview link); quoted, struck-through or code text is skipped (a ruling may quote the phrases); draft
   widgets (message_compose*) are skipped. Fail open: a wording gate never blocks on a crash.
   DISC-461 (operator 6 Dec, Portfolio chat, a screenshot: the coordinator re-hosted a thread's look card "Preview ready: 404
   board landing. Does the landing look right now?" in the project chat, alone; "just presenting me with something to make a
   decision without the context or the link to review"; "the best context is usually already in the thread"). A thread's card
   stays in its thread, beside the message that carries what changed, why and the link (plan-stop holds a thread turn that
   posts a card without it). A post that re-hosts a card elsewhere (a non-empty `decision_ids`) is refused by key, not wording:
   the coordinator posts one line per open ask instead, with the thread's ask quoted, the review link and the thread link. */
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const I_WILL = String.raw`\b(?:I(?:'|’)?ll|I will|we(?:'|’)ll|we will)`;
const SENDS_LATER = new RegExp(`${I_WILL} (?:send|post|bring|share|drop|paste|get)(?: over)? (?:you |him )?(?:the |a )?(?:\\w+ ){0,2}?(?:links?|preview)\\b|${I_WILL} send it (?:as soon as|once|when)\\b|\\b(?:preview )?link (?:to follow|to come|coming)\\b|\\b(?:link|preview) will follow\\b|\\bonce (?:the )?(?:link|preview) is ready\\b`, "i");
const NO_LINK_ALWAYS = /\b(?:can(?:'|’)?t|cannot|can not|unable to|not able to|don(?:'|’)?t have a way to) (?:post|share|paste|send) (?:the |a )?(?:preview )?links?\b/i;
const NO_LINK_THREAD = /\b(?:open|find)\b[^.\n]{0,40}\bthread\b[^.\n]{0,30}\b(?:link|preview)\b|\b(?:link|preview) is in the [\w\s-]{0,30}thread\b|\b(?:find|get) the (?:preview|link)\b[^.\n]{0,40}\bthread\b/i;
const WAITING = /\b(?:waiting (?:on|for)|blocked on|awaiting|pending) (?:you|your \w+)\b|\bneeds? (?:you|your \w+)\b/i;
const URL = /https?:\/\/\S+/;

/** The message text without quoted or struck-through spans. */
const plain = (t) => t.replace(/~~[\s\S]*?~~/g, " ").replace(/^>.*$/gm, " ").replace(/`[^`]*`|"[^"]*"|“[^”]*”|(?<![\w])'(?:[^'\n]|(?<=\w)'(?=\w)){3,}'(?![\w])/g, " ");

const hit = (re, text) => text.match(re)?.[0] ?? null;
const flat = (t) => plain(t).replace(/\*\*|__/g, "").replace(/[\s\u00a0]+/g, " "); // bold marks and any line break, double or non-breaking space read as one space

/** The reason a message is held, or null. `input` is the tool input. */
export function verdict(input) {
  if (!input || typeof input !== "object") return null;
  if (/message_compose/i.test(String(input.widget ?? input.name ?? input.type ?? ""))) return null;
  const rehost = [input.decision_ids, input.decision_id].flat().filter(Boolean);
  if (rehost.length)
    return `a thread's card stays in its thread, beside the message that opens with its review link and Check list; it is never re-hosted (decision_ids ${rehost.join(", ")}). Post one line per open ask instead: the thread's own ask quoted as written, the link he reviews from, and the thread link [<thread title>](#<thread ts>); he answers on the card in the thread. A go (only where OPERATOR-REPLIES § What needs Jarrad lists one) is a plain question he answers in its thread`;
  const body = typeof input.text === "string" ? input.text : "", question = typeof input.question === "string" ? input.question : "";
  const text = flat(`${body}\n${question}`);
  const link = URL.test(JSON.stringify(input));
  const cant = hit(NO_LINK_ALWAYS, text) ?? (link ? null : hit(NO_LINK_THREAD, text));
  if (cant)
    return `"${cant}": the coordinator reads the thread and puts the link on the card; it never says it can't post a link or sends him into a thread for it`;
  const later = link ? null : hit(SENDS_LATER, text);
  if (later)
    return `"${later}": a link still to come is status, not an ask: say what is building and what ends the wait, and send the card when the link is up`;
  // A decision card's own question is the ask in its fixed form (a scope or laptop call has no link); a message body is not.
  const asking = link ? null : hit(WAITING, flat(body));
  const lookCard = link ? null : (() => { const q = flat(question); return /\b(?:look|preview)\b/i.test(q) ? hit(WAITING, q) : null; })();
  if (lookCard)
    return `"${lookCard}": a look card goes up beside the message that carries its preview link; until the link is up the look is status, not a card`;
  if (asking)
    return `"${asking}": an ask goes on a decision card, with its link when it has one, once it is ready; until then it is status. A status with nothing open says "no open asks"`;
  return null;
}

function run() {
  let reason = null;
  try {
    reason = verdict(JSON.parse(readFileSync(0, "utf8") || "{}").tool_input);
  } catch { process.exit(0); }
  if (!reason) process.exit(0);
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `unready-ask-gate: not sent. ${reason} (OPERATOR-REPLIES § Asks, the queue and the Status Board).` } }));
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
