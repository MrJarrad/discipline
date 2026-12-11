#!/usr/bin/env node
/* PreToolUse (mcp__hearthbot__start_thread) — DISC-462 (operator 2026-12-06: his "yes" to "actually send mechanical jobs to
   Haiku"; the routing log showed 1 Haiku thread in 398, because a thread started with no model takes the project default).
   A coordinator starts every thread with an explicit model from the routing table (skills/model-routing § Thread models;
   Jarrad's standing instruction in every project's instructions). A start with no model, or a word that is not a model, is
   held once with the table; the same start again within the hour goes through, so a refused model never strands the work. Scheduled tasks
   that start fresh threads cannot carry a model at all (create_trigger has none and update_trigger refuses them), so their
   runs take the project default (skills/model-routing/references/OUTCOME-LOG.md, the "Scheduled tasks" paragraph of § Pick the thread's model when the thread starts).
   DISC-470 (11 Dec retrospective: design and motion builds loaded none of their skills; a skill a brief names loads, one it
   leaves out does not): the start must also carry a `Skills:` line naming the skills the job loads before its first tool,
   or `Skills: none`. A start missing either is held once, naming both.
   Any read or parse error passes silently. */
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TAG = "thread-model-gate:";
export const MODEL = /^(haiku|sonnet|opus|fable)$|^claude-(haiku|sonnet|opus|fable)-[\w.-]+$/;
export const TABLE =
  "haiku for mechanical work (mirror refreshes, routine checks, sweeps, merging reviewed PRs); sonnet by default (build, fix, research, docs); " +
  "opus for motion and design builds (design-build); the hard-work tier (fable while Jarrad's Fable resets last, else opus) for hard debugging and perf, " +
  "independent merge reviews, design calls judged by eye and architecture; opus or fable for published copy";

/* A cloud coordinator keeps no transcript on disk, so a hold is remembered in a small file: the same title held in the last
   hour goes through. A hold that cannot be remembered is not made, so an unwritable file never holds every start. */
const FILE = () => join(homedir(), ".claude", "thread-model-gate.json");
const HOUR = 36e5;
export function heldBefore(title, now, file = FILE()) {
  let held = {};
  try { held = JSON.parse(readFileSync(file, "utf8")); } catch {}
  const fresh = Object.fromEntries(Object.entries(held).filter(([, t]) => now - t < HOUR));
  const seen = title in fresh;
  if (!seen) fresh[title] = now;
  try { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(fresh)); } catch { return true; }
  return seen;
}

/* "Skills: a, b", "**Skills:** a" or "Skills to load:" with the names on the same line or as a list below, or a "## Skills"
   heading over them; a sentence that only starts with the word ("Skills matter") is not one. */
export const SKILLS_LINE = /^[ \t>*_-]*(?:#+[ \t]*Skills\b[^\n]*\n[ \t>*_-]*[\w`]|(?:#+[ \t]*)?\**Skills\b[^\n:]*:\**[ \t]*(?:[^\s*:]|\n[ \t]*(?:[-*]|\d+\.)[ \t]*\S))/im;
export const SKILLS =
  "a UI build or look change: design-craft, markup-standard; anything that moves on screen: motion; against Figma: capture-figma; " +
  "a build checked against its design: audit-build; Next.js: nextjs; images or video on screen: media-loading; still broken after a fix: diagnosing-bugs; " +
  "a review: merge-review; research: research-synthesis (routing § Job table and § Work-type skills)";

const modelPart = (model) =>
  `${model ? `"${model}" is not a model word` : "this thread has no model, so it would run on the project default"}. ` +
  `Set model from the routing table (Jarrad's standing instruction in this project's instructions): ${TABLE}. ` +
  `If fable is refused, start it on opus; if another model is refused, start it on the next one up; say so in one line.`;
const skillsPart =
  `the instructions have no "Skills:" line, so the thread starts without the skills its work needs. ` +
  `Add one line, "Skills: <names>", naming the skills the thread loads before its first tool: ${SKILLS}; "Skills: none" when no skill applies.`;

export const reason = (model, { needsModel = true, needsSkills = false } = {}) =>
  `${TAG} ` + [needsModel && modelPart(model), needsSkills && skillsPart].filter(Boolean).join(" Also, ") + " Then start it again.";

function run() {
  try {
    const input = JSON.parse(readFileSync(0, "utf8") || "{}");
    const model = String(input.tool_input?.model ?? "").trim();
    const needsModel = !MODEL.test(model);
    const needsSkills = !SKILLS_LINE.test(String(input.tool_input?.instructions ?? ""));
    if (!needsModel && !needsSkills) process.exit(0);
    const now = Number(process.env.DISCIPLINE_NOW_MS) || Date.now();
    if (heldBefore(String(input.tool_input?.title || input.tool_input?.instructions || "").slice(0, 200), now)) process.exit(0);
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason(model, { needsModel, needsSkills }) } }));
  } catch {
    /* fail open */
  }
  process.exit(0);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
