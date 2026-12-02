#!/usr/bin/env node
/* PreToolUse (messages to the operator) — operator 2 Dec 2026, Portfolio chat: a status reply said a look "is waiting on
   you" and "I'll send the preview link as soon as it's ready" with no link; a coordinator said "I can't post links from
   here" and sent him into a thread for it. An ask is only what he can act on now (OPERATOR-REPLIES § Asks).
   The ask words are RESERVED, not guessed at: "waiting on you", "needs you:", "blocked on you", "awaiting your ...",
   "I'll send the link" and "can't post links" appear only in a message that carries an https link, i.e. in an ask that is
   ready. Everything else, a status with nothing open included, says "no open asks". No negation, slot or sentence logic:
   a gate that guesses at prose leaks (three review rounds on 1.232.0 added phrasings and still found more). Read in
   `text` and `question` only; quoted, struck-through or code text is skipped (a ruling may quote the phrases); draft
   widgets (message_compose*) are skipped. Fail open: a wording gate never blocks on a crash. */
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const I_WILL = String.raw`\b(?:I(?:'|’)?ll|I will|we(?:'|’)ll|we will)`;
const SENDS_LATER = new RegExp(`${I_WILL} (?:send|post|bring|share|drop|paste|get)(?: over)? (?:you |him )?(?:the |a )?(?:\\w+ ){0,2}?(?:links?|preview)\\b|${I_WILL} send it (?:as soon as|once|when)\\b|\\b(?:preview )?link (?:to follow|to come|coming)\\b|\\b(?:link|preview) will follow\\b|\\bonce (?:the )?(?:link|preview) is ready\\b`, "i");
const NO_LINK_ALWAYS = /\b(?:can(?:'|’)?t|cannot|can not|unable to|not able to|don(?:'|’)?t have a way to) (?:post|share|paste|send) (?:the |a )?(?:preview )?links?\b/i;
const NO_LINK_THREAD = /\b(?:open|find)\b[^.\n]{0,40}\bthread\b[^.\n]{0,30}\b(?:link|preview)\b|\b(?:link|preview) is in the [\w\s-]{0,30}thread\b|\b(?:find|get) the (?:preview|link)\b[^.\n]{0,40}\bthread\b/i;
const WAITING = /\b(?:waiting (?:on|for)|blocked on|awaiting|pending) (?:you|your \w+)\b|\bneeds? (?:you(?=:| to\b)|your \w+)/i;
const URL = /https?:\/\/\S+/;

/** The message text without quoted or struck-through spans. */
const plain = (t) => t.replace(/~~[\s\S]*?~~/g, " ").replace(/^>.*$/gm, " ").replace(/`[^`]*`|"[^"]*"|“[^”]*”|(?<![\w])'(?:[^'\n]|(?<=\w)'(?=\w)){3,}'(?![\w])/g, " ");

const hit = (re, text) => re.test(text);

/** The reason a message is held, or null. `input` is the tool input. */
export function verdict(input) {
  if (!input || typeof input !== "object") return null;
  if (/message_compose/i.test(String(input.widget ?? input.name ?? input.type ?? ""))) return null;
  const raw = [input.text, input.question].filter((s) => typeof s === "string").join("\n");
  const text = plain(raw).replace(/\*\*|__/g, ""); // bold or underlined words read as plain words
  const link = URL.test(JSON.stringify(input));
  if (hit(NO_LINK_ALWAYS, text) || (!link && hit(NO_LINK_THREAD, text)))
    return "the coordinator reads the thread and puts the link on the card; it never says it can't post a link or sends him into a thread for it";
  if (hit(SENDS_LATER, text) && !link)
    return "a link still to come is status, not an ask: say what is building and what ends the wait, and send the card when the link is up";
  if (hit(WAITING, text) && !link)
    return "an ask goes on a decision card with its link once the link is up; until then it is status. A status with nothing open says \"no open asks\"";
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
