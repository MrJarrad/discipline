#!/usr/bin/env node
/* PreToolUse (Write|Edit|MultiEdit) — DISC-518. In a repo that installs a design system (a components.json), UI comes from it.
   Jarrad, 14 Dec 2026: "we haven't actually used the component available already" (Tally's native selects, their arrow
   against the border, where React Bits Pro ships a Select), then "i think we need to broaden this in discipline and in the not
   for tally. the dropdown is just an example". Two holds:
   1. Look first. A thread's first UI edit in a repo whose components.json names registries (React Bits Pro's) is held until
      the thread has searched the system for what it builds: a react-bits-pro MCP call (recommend, search_library, plan_page,
      get_item, compare_previews, install_command) or a `shadcn` search, view, list, info or add. Once a thread (state in
      ~/.claude/system-source-gate.json by session and agent id), so a search that fails never strands the work. This is the
      hold that reaches what no pattern can name (an empty state, a pattern, motion): the build sees what exists before it builds.
   2. Use what exists. An edit that adds native or hand-built UI the system ships (a control, a card or sidebar surface, a
      badge, a button link, a table, a skeleton or spinner, a hand-drawn chart) is refused every time, naming the component.
      Only what an edit adds counts; a Write is judged against the file on disk. Rules: hooks/scripts/lib/system-source-lib.mjs.
   Any read or parse error passes silently. */
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { HOW, MARKUP, SKIP, advice, countKinds, fileFindings, isSystemSource, systemOf } from "../scripts/lib/system-source-lib.mjs";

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

/* Whether the thread has searched the system: a react-bits-pro MCP call or a shadcn lookup in its transcript. */
export function looked(transcript) {
  for (const line of String(transcript).split("\n")) {
    if (!line.includes('"tool_use"')) continue;
    if (/"name"\s*:\s*"mcp__[\w-]*react-bits-pro__(recommend|search_library|plan_page|get_item|compare_previews|install_command|get_preview)"/.test(line)) return true;
    if (/"name"\s*:\s*"Bash"/.test(line) && /\bshadcn(@[\w.-]+)?\s+(search|view|list|info|add|docs)\b/.test(line)) return true;
  }
  return false;
}

/* decide(input, { sys, transcript, state, now }) -> { deny, state }; pure given the system and transcript (tests pass both). */
export function decide(input, opts = {}) {
  const state = opts.state || {};
  const ba = beforeAfter(input.tool_name, input.tool_input);
  if (!ba || !MARKUP.test(ba.path)) return { deny: null, state };
  const sys = "sys" in opts ? opts.sys : systemOf(ba.path);
  if (!sys) return { deny: null, state };
  const rel = relative(sys.root, ba.path);
  if (rel.startsWith("..") || SKIP.test(rel) || isSystemSource(rel, ba.after, sys.components)) return { deny: null, state };

  const after = fileFindings(ba.path, ba.after, sys);
  const had = countKinds(fileFindings(ba.path, ba.before, sys));
  const seen = {};
  const added = after.filter((c) => (seen[c.what] = (seen[c.what] || 0) + 1) > (had[c.what] || 0));
  if (added.length)
    return { deny: `${TAG} this edit builds by hand what the design system already ships, so it would look and behave unlike the rest of the product (Tally's native select drew its own arrow against the border; Pro's Select insets it). ${added.map(advice).join("; ")}. ${HOW}`, state };

  const session = String(input.session_id || "") && `${input.session_id}${input.agent_id ? `:${input.agent_id}` : ""}`;
  if (!sys.registries.length || !session || state[session]) return { deny: null, state };
  const next = { ...state, [session]: { at: opts.now ?? Date.now() } };
  if (opts.transcript === null || looked(opts.transcript)) return { deny: null, state: next };
  return {
    deny: `${TAG} ${rel} is the thread's first UI in a repo that installs ${sys.registries.join(", ")}, and the thread has not searched it. Before building, look for the component, block or pattern that already does this (react-bits-pro MCP: recommend, search_library or plan_page for a page; shadcn: \`npx shadcn@latest search\`), install and compose it, then make the same call again. Asked once a thread.`,
    state: next,
  };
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
    if (next !== state) { try { writeState(next, now); } catch { if (deny?.includes("has not searched")) process.exit(0); /* a look hold that cannot be remembered is not made */ } }
    if (deny) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: deny } }));
  } catch {}
  process.exit(0);
}

try { if (realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) run(); } catch {}
