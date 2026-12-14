#!/usr/bin/env node
/* PreToolUse (mcp__hearthbot__start_remote_control) — DISC-511 (operator 14 Dec 2026, Tally screenshot: "This seems
   inconsistent by project"). He said go to a Tally deploy in the project chat; the coordinator forwarded it; the cloud steps
   ran on it, but the Mac Remote Control session that uploads the Worker refused and he was asked to say go again. A Remote
   Control session starts on one message he wrote in this thread (the call's message_id, or by default the message the turn
   answers). A turn woken by a coordinator relay, another thread or a scheduled wake answers no message of his, so the session
   starts without his go for the step and its own permission check refuses a live change.
   A go is asked and answered in its thread (OPERATOR-REPLIES § Asks, vault ruling 2026-12-14-a-go-is-typed-in-its-thread), so
   the thread names that message. Whether a message is a go is the thread's read, not this hook's (a wording check leaks):
     message_id given     passes when this thread's transcript holds a message of his (from="human") with that id; an id it
                          cannot find is held once an hour (a compacted history may have lost it), then passes.
     message_id missing   passes when the turn's latest wake is a message of his; otherwise refused, naming the fix.
   DISC-520 (operator 14 Dec 2026, Claude desktop setting "Let cloud sessions run commands here in auto mode", turned on):
   a session this tool starts now runs in auto mode anywhere on the Mac with no prompt to him per command, so the prompt that
   used to stop a live change unasked is gone and this hook is the gate. Probed 14 Dec: it is still the only route by which a
   cloud thread runs commands on the Mac (the remote-devices folder shell is a Linux VM, no Mac binaries, no network).
     instructions         must open (first line) "Changes: none." (read-only) or "Changes: <what it changes>."; missing is
                          refused, and anything after "none" but a read-only remark counts as a change.
     Changes not none     the go message must be his first message after the thread's latest question before it
                          (post_message with a "?" outside links): a go answers the thread's ask, never the brief or request
                          that opened the thread, nor a later message after another answer; an id it cannot find is refused.
   No transcript or no wake in it (not a project thread) passes. Any read or parse error passes silently. */
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TAG = "rc-go-gate:";
const HOUR = 36e5;
const FILE = () => join(homedir(), ".claude", "rc-go-gate.json");
const now = () => Number(process.env.DISCIPLINE_NOW_MS) || Date.now();

const textOf = (e) => {
  const c = e?.message?.content;
  return typeof c === "string" ? c : Array.isArray(c) ? c.filter((b) => b?.type === "text").map((b) => b.text).join("\n") : "";
};
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
/** Every <message> tag he wrote (from="human") in a block of wake text. */
export const hisMessages = (text) => (text.match(/<message\b[^>]*>/g) || []).filter((t) => attr(t, "from") === "human");

/** The transcript (JSONL text) in order: wakes (user entries carrying a wake or a relay) and the thread's questions
    (post_message calls whose text asks one). */
export function events(jsonl) {
  const out = [];
  for (const line of jsonl.split("\n")) {
    if (!line.trim()) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.type === "user") {
      const t = textOf(e);
      if (/<wake\b|<coordinator-relay\b|<relay\b/.test(t)) out.push({ wake: t });
    } else if (e.type === "assistant" && Array.isArray(e.message?.content)) {
      for (const b of e.message.content)
        if (b?.type === "tool_use" && /post_message$/.test(b.name || "") && /\?/.test(String(b.input?.text || "").replace(/\]\([^)]*\)|\S+:\/\/\S+/g, "")))
          out.push({ asked: true });
    }
  }
  return out;
}
export const wakes = (jsonl) => events(jsonl).filter((e) => e.wake).map((e) => e.wake);
/** "none", the declared changes, or null when the instructions declare nothing. */
export const changes = (instructions) =>
  (typeof instructions === "string" && instructions.trimStart().match(/^Changes:[ \t]*(.+?)(?:\.\s|\.?$|\n)/i)?.[1].trim()) || null;
/** A read-only declaration: "none", optionally with a read-only remark, and nothing else. */
const isNone = (declared) => /^none(?:\s*[,;(-]\s*read[- ]only\)?)?$/i.test(declared);

const FIX =
  "Ask the go in this thread as a plain question, naming every step it covers, Mac steps included, and start the session on the message where he " +
  "typed that go (message_id), never on another message of his. A go he gave in the project chat and the coordinator forwarded covers cloud steps only (OPERATOR-REPLIES § Asks).";

/** "ok", "unknown-id" (held once) or a refusal reason. */
export function verdict(input, jsonl) {
  const ev = events(jsonl);
  const all = ev.filter((e) => e.wake);
  if (!all.length) return "ok";
  const declared = changes(input?.instructions);
  if (!declared)
    return `${TAG} not started. The session runs in auto mode on his Mac, so its instructions open with what it changes: "Changes: none." for a read-only job, or "Changes: <each live or Mac change>." naming what his go covers.`;
  const id = typeof input?.message_id === "string" ? input.message_id.trim() : "";
  const isGo = (e) => e.wake && hisMessages(e.wake).some((t) => (id ? attr(t, "id") === id : attr(t, "trigger") === "true"));
  const none = isNone(declared);
  if (id && !all.some(isGo)) return none ? "unknown-id" : `${TAG} not started. message_id ${id} is not a message Jarrad wrote in this thread, and this session declares changes (${declared}), so it cannot start on it. ${FIX}`;
  if (!id && !isGo(all[all.length - 1]))
    return `${TAG} not started. This turn answers no message Jarrad wrote in this thread (it was woken by a relay or a scheduled wake), so the Mac session would start without his go for this step. ${FIX}`;
  if (none) return "ok";
  // The go is his first message after the thread's latest question before it.
  const at = id ? ev.findIndex(isGo) : ev.length - 1 - [...ev].reverse().findIndex(isGo);
  const q = ev.slice(0, at).map((e) => !!e.asked).lastIndexOf(true);
  if (q >= 0 && !ev.slice(q + 1, at).some((e) => e.wake && hisMessages(e.wake).length)) return "ok";
  return `${TAG} not started. It declares changes (${declared}) but the message it starts on answers no question this thread asked, so it is his request, not his go, and in auto mode nothing on the Mac asks him again. ${FIX}`;
}

export function heldBefore(key, t, file = FILE()) {
  let held = {};
  try { held = JSON.parse(readFileSync(file, "utf8")); } catch {}
  const fresh = Object.fromEntries(Object.entries(held).filter(([, v]) => t - v < HOUR));
  const seen = key in fresh;
  if (!seen) fresh[key] = t;
  try { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(fresh)); } catch { return true; }
  return seen;
}

function run() {
  let reason = null;
  try {
    const input = JSON.parse(readFileSync(0, "utf8") || "{}");
    if (!input.transcript_path) return;
    const v = verdict(input.tool_input, readFileSync(input.transcript_path, "utf8"));
    if (v === "ok") return;
    if (v === "unknown-id") {
      if (heldBefore(`${input.session_id}:${input.tool_input.message_id}`, now())) return;
      reason = `${TAG} held once. message_id ${input.tool_input.message_id} is not a message Jarrad wrote in this thread's history. Name the message where he typed the go for this step; any other message of his starts the session without it and it refuses again. If it is his and fell out of a compacted history, start again: the same call passes within the hour. ${FIX}`;
    } else reason = v;
  } catch { return; }
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
