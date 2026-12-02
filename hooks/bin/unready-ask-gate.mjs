#!/usr/bin/env node
/* PreToolUse (messages to the operator) — operator 2 Dec 2026, Portfolio chat: a status reply said a look "is waiting on
   you" and "I'll send the preview link as soon as it's ready" with no link; a coordinator said "I can't post links from
   here" and sent him into a thread for it. An ask is only what he can act on now (OPERATOR-REPLIES § Asks). A message that
   announces an ask or a link still to come, or sends him to a thread for a link, is denied with the fix. A message that
   carries an https link passes the "waiting on you" test. Fail open: a wording gate never blocks a message on a crash. */
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SENDS_LATER = /\bI(?:'|’)ll (?:send|post|bring|share) (?:you |him )?(?:the |a )?(?:preview )?link\b|\bonce (?:it(?:'|’)s|the (?:link|preview) is) ready\b/i;
const NO_LINK = /\b(?:can(?:'|’)?t|cannot|unable to) post (?:a )?links?\b|\blink is in the [\w\s-]{0,30}thread\b/i;
const WAITING = /\bwaiting on you\b|\bwaiting for you\b/i;
const URL = /https?:\/\/\S+/;

const strings = (v, out = []) => {
  if (typeof v === "string") out.push(v);
  else if (v && typeof v === "object") Object.values(v).forEach((x) => strings(x, out));
  return out;
};

/** The reason a message is held, or null. */
export function verdict(input) {
  const text = strings(input).join("\n");
  if (NO_LINK.test(text))
    return "the coordinator reads the thread and puts the link on the card; it never says it can't post a link or sends him into a thread for it";
  if (SENDS_LATER.test(text) && !URL.test(text))
    return "a link still to come is status, not an ask: say what is building and what ends the wait, and send the card when the link is up";
  if (WAITING.test(text) && !URL.test(text))
    return "\"waiting on you\" is an ask: put it on a decision card with its link once the link is up; until then it is status";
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
