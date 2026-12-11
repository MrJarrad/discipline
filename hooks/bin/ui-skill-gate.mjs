#!/usr/bin/env node
/* PreToolUse (Write|Edit|MultiEdit|Bash) — DISC-470 (11 Dec retrospective over 53 usage rows: design and motion builds loaded
   none of the build skills; motion missed on 2 threads, design-craft on 3, markup-standard on 1, while merge-review, which a
   hook asks for, loaded on every review). A thread whose first edit to UI or motion code arrives with the skill for that work
   not loaded is held once, naming the skill; it loads it and makes the same call again.
     markup a browser renders (.tsx .jsx .html .vue .svelte .astro .mdx)  -> design-craft, markup-standard
     a stylesheet (.css .scss .sass .less)                                -> design-craft
     script that drives what a user sees (DOM reads and writes: classList,
     style, getBoundingClientRect, viewport size, pointer events)          -> design-craft
     code that moves: a motion-named path, or keyframes, transitions, durations
     and easings, springs, view transitions, requestAnimationFrame, Tailwind
     transition and animate classes, an animation library in it         -> motion
   An Edit is read with the file it edits, so a one-line change to a hover rule in a .ts file counts as UI work.
   A Bash call counts only for the files it writes: an in-place sed or perl, a formatter's --write, a redirect, tee, cp or
   mv onto it, or the file a node or python write call names (quoted text such as a comment body is not a write). Tests,
   e2e, fixtures, type declarations, node_modules and /tmp are not shipped UI. Each skill is held at most once per thread
   or subagent (remembered in ~/.claude/ui-skill-gate.json by session and agent id; a subagent reads its own transcript
   when the hook is given one), so a load that fails never strands the work.
   Any read or parse error passes silently. */
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TAG = "ui-skill-gate:";
const MARKUP = /\.(tsx|jsx|html?|vue|svelte|astro|mdx)$/i;
const STYLE = /\.(css|scss|sass|less)$/i;
const CODE = /\.(tsx|jsx|html?|vue|svelte|astro|mdx|css|scss|sass|less|[cm]?[jt]s)$/i;
const SKIP = /(^|\/)(node_modules|\.git|\.claude|__tests__|tests?|e2e|fixtures)\/|^(\/private)?\/tmp\/|\.(test|spec|stories)\.[a-z]+$|\.d\.ts$/i;
const MOTION_PATH = /(^|[\/._-])(motion|anim(ation|ations|ate|ates)?|transitions?|easing|springs?|keyframes?|tweens?|stagger)([\/._-]|$)/i;
export const MOTION_CODE = /@keyframes|\b(transition|animation)(-[a-z-]+)?\s*[:=]|\b(transition|animation)(Duration|TimingFunction|Delay|Name)\b|requestAnimationFrame|cubic-bezier|\beas(e|ing)(In|Out|InOut)?\s*[:=(]|\{[^}]{0,400}\bduration\s*:[^}]{0,400}\b(eas(e|ing)|delay|fill|iterations)\b|\{[^}]{0,400}\b(eas(e|ing)|delay|fill|iterations)\b[^}]{0,400}\bduration\s*:|\banime\(|startViewTransition|view-transition|\buse(Spring|Animate|AnimationFrame|Transition|ScrollTrigger)\b|framer-motion|motion\/react|<motion\.|\bgsap\b|\.animate\(|\bstagger\(|\blerp\(|\.style\.(transform|opacity|translate|scale|rotate)\s*=\s*(`[^`]*\$\{|String\(|[a-z_(])|set(Timeout|Interval)\([^;]{0,400}\.(style\.|classList\.)|:(hover|active|focus)[^{]{0,200}\{[^}]{0,400}\btransform\s*:|["'`\s](transition-[a-z]+|animate-[a-z][\w-]*|duration-\d+|ease-(in|out|linear)[\w-]*)["'`\s]/;
export const UI_CODE = /\bclassList\b|\.style\.[a-z]|getBoundingClientRect|\binner(Height|Width)\b|matchMedia\(|\b(Intersection|Resize)Observer\b|addEventListener\(\s*["'](pointer|mouse|scroll|wheel|touch|focus|blur)|\bon(Pointer|Mouse)[A-Z]|\bscroll(Y|Top)\b/;
const PATH_TOKEN = /[\w@~.\/-]+\.(tsx|jsx|html?|vue|svelte|astro|mdx|css|scss|sass|less|[cm]?[jt]s)\b/gi;
/* A node or python call that writes a file, capturing the file it names. */
const SCRIPT_WRITES = [
  /\bwriteFile(?:Sync)?\(\s*["'`]([^"'`]+)["'`]/g,
  /\bopen\(\s*["']([^"']+)["']\s*,\s*["'][wa]\+?b?["']/g,
  /\bPath\(\s*["']([^"']+)["']\s*\)\.write_(?:text|bytes)\(/g,
];
const unquote = (seg) => seg.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, "''");

/* The files a shell command writes: the target of a redirect, tee, cp or mv; every file an in-place sed or perl names;
   every file a script that writes files names (it cannot be told which it writes). Reads write nothing. */
export function bashTargets(cmd) {
  const out = [];
  const text = String(cmd);
  for (const raw of text.split(/&&|\|\||;|\n|\|/)) {
    const seg = unquote(raw); /* a redirect or path inside quoted text (a comment body, a sed script) writes nothing */
    for (const m of seg.matchAll(/(?:^|[^0-9&>])>>?\s*([\w@~.\/-]+)/g)) out.push(m[1]);
    for (const m of seg.matchAll(/\btee\s+(?:-a\s+)?([\w@~.\/-]+)/g)) out.push(m[1]);
    const words = seg.trim().split(/\s+/);
    const verb = words[0] === "git" ? words[1] : words[0];
    if (/^(cp|mv|install)$/.test(verb) && words.length > 2) out.push(words[words.length - 1]);
    if (/\b(sed|perl)\b.*\s(-[a-zA-Z0-9]*i\S*|--in-place)(\s|$)|\s--write\b|\s-w\b(?=.*\b(prettier|biome|eslint)\b)|\b(prettier|biome|eslint)\b.*\s(--write|--fix)\b/.test(seg))
      out.push(...(seg.match(PATH_TOKEN) || []));
  }
  for (const re of SCRIPT_WRITES) for (const m of text.matchAll(re)) out.push(m[1]);
  return [...new Set(out)];
}

/* The file an edit changes, as it is now (first 256 KB; none when unreadable). */
function onDisk(path) {
  try { return readFileSync(String(path), "utf8").slice(0, 256 * 1024); } catch { return ""; }
}

/* What one tool call writes: [{ path, text }]. */
export function writes(tool, input = {}) {
  if (tool === "Write") return [{ path: input.file_path, text: input.content }];
  if (tool === "Edit") return [{ path: input.file_path, text: `${input.new_string || ""}\n${onDisk(input.file_path)}` }];
  if (tool === "MultiEdit") return [{ path: input.file_path, text: (input.edits || []).map((e) => e?.new_string || "").join("\n") + `\n${onDisk(input.file_path)}` }];
  if (tool === "Bash") return bashTargets(input.command).map((path) => ({ path, text: String(input.command) }));
  return [];
}

/* The path below its worktree or clone (/home/user/wt/<job>/, /home/user/<repo>/, ~/JHD/<repo>/main/), else its last
   three parts, so a worktree or repo named for motion does not mark every file in it. */
export function inRepo(p) {
  const m = p.match(/^(?:\/home\/user\/wt\/[^/]+|\/home\/user\/[^/]+|.*?\/JHD\/(?:[^/]+\/)+?main|\/Users\/[^/]+\/[^/]+)\/(.+)$/);
  return m ? m[1] : p.split("/").slice(-3).join("/");
}

/* The skills a write calls for, in a stable order. */
export function needed(list) {
  const out = new Set();
  for (const { path, text } of list) {
    const p = String(path || "");
    if (!p || SKIP.test(p) || !CODE.test(p)) continue;
    if (MARKUP.test(p)) { out.add("design-craft"); out.add("markup-standard"); }
    if (STYLE.test(p) || UI_CODE.test(String(text || ""))) out.add("design-craft");
    if (MOTION_PATH.test(inRepo(p)) || MOTION_CODE.test(String(text || ""))) out.add("motion");
  }
  return ["design-craft", "markup-standard", "motion"].filter((s) => out.has(s));
}

/* Skills the thread has loaded, from its transcript: every Skill tool_use, whatever the order of its input fields, and
   every slash command that names a skill. */
export function loaded(transcript) {
  const got = new Set();
  for (const line of String(transcript).split("\n")) {
    if (line.includes('"Skill"') && /"name"\s*:\s*"Skill"/.test(line))
      for (const m of line.matchAll(/"skill"\s*:\s*"(?:[\w-]+:)?([\w-]+)"/g)) got.add(m[1]);
    for (const m of line.matchAll(/<command-name>\/?(?:[\w-]+:)?([\w-]+)<\/command-name>/g)) got.add(m[1]);
  }
  return got;
}

const FILE = () => join(homedir(), ".claude", "ui-skill-gate.json");
const DAY = 864e5;
function readState(file) { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return {}; } }
function writeState(file, state, now) {
  const fresh = Object.fromEntries(Object.entries(state).filter(([, v]) => now - (v.at || 0) < 7 * DAY));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(fresh));
}

export const reason = (skills, path) =>
  `${TAG} ${path} is ${skills.includes("motion") && skills.length === 1 ? "motion" : "UI"} work, and ${skills.map((s) => `\`${s}\``).join(", ")} ` +
  `${skills.length === 1 ? "is" : "are"} not loaded in this thread. Load ${skills.length === 1 ? "it" : "them"} with the Skill tool and apply ${skills.length === 1 ? "it" : "them"} to this change, ` +
  `then make the same call again. Each skill is asked for once a thread.`;

/* decide(input, { transcript, state, now }) -> { deny: string | null, state } — pure, for the tests. */
export function decide(input, { transcript = "", state = {}, now = Date.now() } = {}) {
  const list = writes(input.tool_name, input.tool_input);
  const want = needed(list);
  const session = String(input.session_id || "") && `${input.session_id}${input.agent_id ? `:${input.agent_id}` : ""}`;
  if (!want.length || !session) return { deny: null, state };
  const mine = state[session] || { done: [] };
  const open = want.filter((s) => !mine.done.includes(s));
  if (!open.length) return { deny: null, state };
  const have = loaded(transcript);
  const missing = open.filter((s) => !have.has(s));
  const next = { ...state, [session]: { done: [...new Set([...mine.done, ...open])], at: now } };
  if (!missing.length) return { deny: null, state: next };
  const path = list.map((w) => w.path).find((p) => p && !SKIP.test(p) && CODE.test(p)) || "this file";
  return { deny: reason(missing, path), state: next };
}

function run() {
  try {
    const input = JSON.parse(readFileSync(0, "utf8") || "{}");
    const file = FILE();
    const state = readState(file);
    const now = Number(process.env.DISCIPLINE_NOW_MS) || Date.now();
    const first = decide(input, { transcript: null, state, now });
    if (first.state === state) process.exit(0); /* nothing new to check: no transcript read */
    let transcript = "";
    try { transcript = readFileSync(input.agent_transcript_path || input.transcript_path, "utf8"); } catch { process.exit(0); /* no transcript: pass */ }
    const { deny, state: next } = decide(input, { transcript, state, now });
    try { writeState(file, next, now); } catch { process.exit(0); /* a hold that cannot be remembered is not made */ }
    if (deny) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: deny } }));
  } catch {
    /* fail open */
  }
  process.exit(0);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
