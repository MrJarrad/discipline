#!/usr/bin/env node
/* PreToolUse (messages to the operator) — operator 2 Dec 2026, Portfolio chat: a status reply said a look "is waiting on
   you" and "I'll send the preview link as soon as it's ready" with no link; a coordinator said "I can't post links from
   here" and sent him into a thread for it. An ask is only what he can act on now (OPERATOR-REPLIES § Asks).
   Held, with the fix: (1) a link promised for later, (2) "can't post links" or a send to the thread for a link, (3)
   "waiting on you" / "needs you:" with no https link in the message. A status slot answered with nothing at the start of its line ("Waiting on you: nothing.") passes. It catches these phrase families only; the rest of
   the rule is judgement. Phrases are read in `text` and `question` only; a link anywhere in the input clears the ask. Skipped: draft widgets (message_compose*), quoted or
   struck-through text, and a negation ("nothing is waiting on you"). Fail open: a wording gate never blocks on a crash. */
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const I_WILL = String.raw`\b(?:I(?:'|’)?ll|I will|we(?:'|’)ll|we will)`;
const SENDS_LATER = new RegExp(`${I_WILL} (?:send|post|bring|share|drop|paste|get)(?: over)? (?:you |him )?(?:the |a )?(?:\\w+ ){0,2}?(?:links?|preview)\\b|${I_WILL} send it (?:as soon as|once|when)\\b|\\b(?:preview )?link (?:to follow|to come|coming)\\b|\\b(?:link|preview) will follow\\b|\\bonce (?:the )?(?:link|preview) is ready\\b`, "i");
const NO_LINK_ALWAYS = /\b(?:can(?:'|’)?t|cannot|can not|unable to|not able to|don(?:'|’)?t have a way to) (?:post|share|paste|send) (?:the |a )?(?:preview )?links?\b/i;
const NO_LINK_THREAD = /\b(?:open|find)\b[^.\n]{0,40}\bthread\b[^.\n]{0,30}\b(?:link|preview)\b|\b(?:link|preview) is in the [\w\s-]{0,30}thread\b|\b(?:find|get) the (?:preview|link)\b[^.\n]{0,40}\bthread\b/i;
const WAITING = /\b(?:waiting on|waiting for|blocked on|awaiting) (?:you|your (?:answer|look|go|reply))\b|\bneeds (?:you(?=:)|your (?:look|call|go|answer))|\bpending your\b/i;
const NEGATED = /\b(?:nothing|no|no one|nobody|none|not|isn(?:'|’)t|aren(?:'|’)t)[ \t]+(?:\w+[ \t]+){0,2}$/i;
const NOTHING_AFTER = /^[ \t]*(?:nothing|none|no one)\b/i;
/** A status slot: the phrase opens its line and a colon, dash or table bar answers it with nothing ("Waiting on you: nothing."), unless more follows ("nothing but the hero look"). Mid-sentence punctuation never clears it. */
const SLOT_NOTHING = /^[ \t]*[:\u2013\u2014|-][ \t]*(?:nothing|none|no one)\b(?![ \t]+(?:but|except)\b)/i;
const MARKERS = /^[ \t*_>•|\d.)-]*$/;
const CUT_WORD = /\b(?:is|are|was|and|but|that|which|the|a|an|to|of|for|on|with|by|as|it|so|or|if|then|because|while)\s*$/i;
/** True when `before` ends at the start of a line (list or table markers aside) that does not continue a sentence wrapped from the line above. */
const opensSlot = (before) => {
  const i = before.lastIndexOf("\n"), cur = before.slice(i + 1);
  if (!MARKERS.test(cur)) return false;
  if (i < 0 || /[*•|\d>-]/.test(cur)) return true;
  const prev = before.slice(0, i).split("\n").reverse().find((l) => l.trim());
  return !prev || !CUT_WORD.test(prev);
};
const URL = /https?:\/\/\S+/;

/** The message text without quoted or struck-through spans. */
const plain = (t) => t.replace(/~~[\s\S]*?~~/g, " ").replace(/^>.*$/gm, " ").replace(/`[^`]*`|"[^"]*"|“[^”]*”|(?<![\w])'(?:[^'\n]|(?<=\w)'(?=\w)){3,}'(?![\w])/g, " ");

const hit = (re, text) => {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  for (const m of text.matchAll(g))
    {
      const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length);
      if (!NEGATED.test(before.slice(-40)) && !NOTHING_AFTER.test(after) && !(opensSlot(before) && SLOT_NOTHING.test(after))) return true;
    }
  return false;
};

/** The reason a message is held, or null. `input` is the tool input. */
export function verdict(input) {
  if (!input || typeof input !== "object") return null;
  if (/message_compose/i.test(String(input.widget ?? input.name ?? input.type ?? ""))) return null;
  const raw = [input.text, input.question].filter((s) => typeof s === "string").join("\n");
  const text = plain(raw).replace(/\*\*|__/g, ""); // bold or underlined labels read as plain words
  const link = URL.test(JSON.stringify(input));
  if (hit(NO_LINK_ALWAYS, text) || (!link && hit(NO_LINK_THREAD, text)))
    return "the coordinator reads the thread and puts the link on the card; it never says it can't post a link or sends him into a thread for it";
  if (hit(SENDS_LATER, text) && !link)
    return "a link still to come is status, not an ask: say what is building and what ends the wait, and send the card when the link is up";
  if (hit(WAITING, text) && !link)
    return "an ask goes on a decision card with its link once the link is up; until then it is status";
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
