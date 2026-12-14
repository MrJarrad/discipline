#!/usr/bin/env node
/* PreToolUse (Write|Edit|MultiEdit) — DISC-518. In a repo that installs a design system (a components.json), UI comes from it.
   Jarrad, 14 Dec 2026: "we haven't actually used the component available already" (Tally's native selects, their arrow
   against the border, where React Bits Pro ships a Select), then "i think we need to broaden this in discipline and in the not
   for tally. the dropdown is just an example". An edit is refused, every time, when:
   1. it adds a native control the system ships (a select, dialog, button, table...), naming the component;
   2. it makes a new UI file without a true record of where its pieces come from (`system:` naming the components and blocks it
      imports, `custom: <what and why>` for a piece the system lacks, or `system: installed @<registry>/<item>`), or breaks the
      record a file already has;
   3. it makes a new UI file (not an installed one) and the thread has not searched the system since its last new UI file: a
      react-bits-pro MCP lookup (recommend, search_library, plan_page, get_item, get_preview, compare_previews) or a `shadcn`
      search, view, list, info or docs. The count of lookups at each new file is kept in ~/.claude/system-source-gate.json by
      session and agent id; with no readable transcript the hold is not made.
   Rules: hooks/scripts/lib/system-source-lib.mjs. Files written through Bash meet the same rules at commit (commit-gate).
   Any read or parse error passes silently. */
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { HOW, MARKUP, SKIP, changeProblems, header, inUiFolder, isUi, systemOf } from "../scripts/lib/system-source-lib.mjs";

const TAG = "system-source-gate:";
const read = (p) => { try { return readFileSync(String(p), "utf8"); } catch { return ""; } };

/* The file's text before and after the call, or null for a call that writes no file. */
export function beforeAfter(tool, input = {}) {
  const path = input.file_path;
  if (!path) return null;
  const now = read(path);
  if (tool === "Write") return { path, before: now, after: String(input.content ?? "") };
  const edits = tool === "Edit" ? [input] : tool === "MultiEdit" ? input.edits || [] : null;
  if (!edits) return null;
  let after = now;
  for (const e of edits) {
    const from = String(e?.old_string ?? ""), to = String(e?.new_string ?? "");
    after = from && after.includes(from) ? (e.replace_all ? after.split(from).join(to) : after.replace(from, () => to)) : `${after}\n${to}`;
  }
  return { path, before: now, after };
}

const LOOKUP_MCP = /^mcp__[\w-]*react-bits-pro__(recommend|search_library|plan_page|get_item|compare_previews|get_preview)$/;
const LOOKUP_CLI = /\bshadcn(@[\w.-]+)?\s+(search|view|list|info|docs)\b/;
/* How many times the thread has searched the system: react-bits-pro lookups and shadcn lookups among the tool calls the
   assistant made in its transcript (text that only mentions one, a prompt or a tool result, is not a call). */
export function lookups(transcript) {
  let n = 0;
  for (const line of String(transcript).split("\n")) {
    if (!line.includes('"tool_use"')) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    const content = entry?.message?.role === "assistant" ? entry.message.content : null;
    for (const c of Array.isArray(content) ? content : []) {
      if (c?.type !== "tool_use") continue;
      if (LOOKUP_MCP.test(String(c.name)) || (c.name === "Bash" && LOOKUP_CLI.test(String(c.input?.command || "")))) n++;
    }
  }
  return n;
}

/* decide(input, { sys, transcript, state }) -> { deny, state }; pure given the system and transcript (tests pass both). */
export function decide(input, opts = {}) {
  const state = opts.state || {};
  const ba = beforeAfter(input.tool_name, input.tool_input);
  if (!ba || !MARKUP.test(ba.path)) return { deny: null, state };
  const sys = "sys" in opts ? opts.sys : systemOf(ba.path);
  if (!sys) return { deny: null, state };
  const rel = relative(sys.root, ba.path);
  if (rel.startsWith("..") || SKIP.test(rel) || inUiFolder(rel, sys.ui)) return { deny: null, state };

  const problems = changeProblems(ba.path, ba.before, ba.after, sys);
  const isNew = !ba.before.trim() && isUi(ba.path, ba.after) && !header(ba.after)?.installed;
  const session = String(input.session_id || "") && `${input.session_id}${input.agent_id ? `:${input.agent_id}` : ""}`;
  let next = state;
  if (isNew && session && opts.transcript != null) {
    const n = lookups(opts.transcript), last = state[session]?.lookups ?? 0;
    if (n <= last)
      problems.push(`${rel} is new UI and the thread has not searched the system since ${last ? "its last new UI file" : "it started"}: look for the component, block or pattern that already does this first (react-bits-pro MCP: recommend, search_library, or plan_page for a page; shadcn: \`npx shadcn@latest search\`)`);
    else next = { ...state, [session]: { lookups: n, at: opts.now ?? Date.now() } };
  }
  if (problems.length)
    return { deny: `${TAG} UI in this repo comes from its design system${sys.registries.length ? ` (${sys.registries.join(", ")})` : ""}, so it looks and behaves like the rest of the product (Tally's native select drew its own arrow against the border; Pro's Select insets it). ${problems.join("; ")}. ${HOW}`, state };
  return { deny: null, state: next };
}

const FILE = () => join(homedir(), ".claude", "system-source-gate.json");
function readState() { try { return JSON.parse(readFileSync(FILE(), "utf8")); } catch { return {}; } }
function writeState(state, now) {
  const fresh = Object.fromEntries(Object.entries(state).filter(([, v]) => now - (v.at || 0) < 7 * 864e5));
  mkdirSync(dirname(FILE()), { recursive: true });
  writeFileSync(FILE(), JSON.stringify(fresh));
}

function run() {
  try {
    const input = JSON.parse(readFileSync(0, "utf8") || "{}");
    const now = Number(process.env.DISCIPLINE_NOW_MS) || Date.now();
    const state = readState();
    let transcript = null;
    try { transcript = readFileSync(input.agent_transcript_path || input.transcript_path, "utf8"); } catch {}
    const { deny, state: next } = decide(input, { state, transcript, now });
    if (next !== state) { try { writeState(next, now); } catch {} }
    if (deny) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: deny } }));
  } catch {}
  process.exit(0);
}

try { if (realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) run(); } catch {}
