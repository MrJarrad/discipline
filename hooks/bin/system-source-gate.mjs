#!/usr/bin/env node
/* PreToolUse (Write|Edit|MultiEdit) — DISC-519. In a repo that installs a design system (a components.json), UI comes from it.
   Jarrad, 14 Dec 2026: "we haven't actually used the component available already" (Tally's native selects, their arrow
   against the border, where React Bits Pro ships a Select), then "i think we need to broaden this in discipline and in the not
   for tally. the dropdown is just an example". An edit is refused, every time, when:
   1. it adds a native control the system ships (a select, dialog, button, table...), naming the component;
   2. it makes a file UI (new, or markup edited into a stub) without a true record of where its pieces come from (`system:`
      naming the components and blocks it imports from the system, or `custom: <what and why>` citing where the operator
      agreed it), or makes a record untrue; or it writes a new file into shadcn's ui folder by hand (only the CLI writes
      there, and the install hook records what it writes);
   3. it writes the install ledger (.discipline/system-installs.json): only the system-install-record hook writes it;
   4. it makes a file UI and the thread has not searched the system since its last new UI file: a
      react-bits-pro MCP lookup (recommend, search_library, plan_page, get_item, get_preview, compare_previews) or a `shadcn`
      search, view, list, info or docs. The count of lookups at each new file is kept in ~/.claude/system-source-gate.json by
      session and agent id; with no readable transcript the hold is not made.
   Rules: hooks/scripts/lib/system-source-lib.mjs. Files written through Bash meet the same rules at commit (commit-gate).
   Any read or parse error passes silently. */
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { HOW, MARKUP, SKIP, becomesUi, changeProblems, inUiFolder, systemOf, toolCalls } from "../scripts/lib/system-source-lib.mjs";
import { LEDGER_RE } from "../scripts/lib/system-installs.mjs";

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
/* How many times the thread has searched the system: react-bits-pro lookups and shadcn lookups among its tool calls. */
export const lookups = (transcript) =>
  toolCalls(transcript).filter(({ name, input }) => LOOKUP_MCP.test(name) || (name === "Bash" && LOOKUP_CLI.test(String(input.command || "")))).length;

/* decide(input, { sys, transcript, state }) -> { deny, state }; pure given the system and transcript (tests pass both). */
export function decide(input, opts = {}) {
  const state = opts.state || {};
  const ba = beforeAfter(input.tool_name, input.tool_input);
  if (ba && LEDGER_RE.test(String(ba.path).split("\\").join("/")))
    return { deny: `${TAG} the install ledger is written only by the system-install-record hook, at a real \`shadcn add\` (what the CLI wrote) or a \`shadcn view <item>\` whose source a file matches; a hand-written entry would make a hand-built file pass as the registry's. Run the install or the view instead.`, state };
  if (!ba || !MARKUP.test(ba.path)) return { deny: null, state };
  const sys = "sys" in opts ? opts.sys : systemOf(ba.path);
  if (!sys) return { deny: null, state };
  const rel = relative(sys.root, ba.path);
  if (rel.startsWith("..") || SKIP.test(rel)) return { deny: null, state };

  const problems = changeProblems(ba.path, ba.before, ba.after, sys);
  const isNew = becomesUi(ba.path, ba.before, ba.after) && !inUiFolder(rel, sys.ui);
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
/* Writes only the keys this call changed, over the file as it is now (another agent's count is kept), atomically. */
function writeState(prev, next, now) {
  const merged = { ...readState() };
  for (const [k, v] of Object.entries(next)) if (prev[k] !== v) merged[k] = v;
  const fresh = Object.fromEntries(Object.entries(merged).filter(([, v]) => now - (v.at || 0) < 7 * 864e5));
  mkdirSync(dirname(FILE()), { recursive: true });
  const tmp = `${FILE()}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(fresh));
  renameSync(tmp, FILE());
}

function run() {
  try {
    const input = JSON.parse(readFileSync(0, "utf8") || "{}");
    const now = Number(process.env.DISCIPLINE_NOW_MS) || Date.now();
    const state = readState();
    const path = String(input.tool_input?.file_path || "");
    if (!MARKUP.test(path) && !LEDGER_RE.test(path.split("\\").join("/"))) process.exit(0); // read nothing for a file the rule never reaches
    let transcript = null;
    try { transcript = readFileSync(input.agent_transcript_path || input.transcript_path, "utf8"); } catch {}
    const { deny, state: next } = decide(input, { state, transcript, now });
    if (next !== state) { try { writeState(state, next, now); } catch {} }
    if (deny) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: deny } }));
  } catch {}
  process.exit(0);
}

try { if (realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) run(); } catch {}
