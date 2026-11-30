#!/usr/bin/env node
/* mac-job-check — lints a queue/mac/pending/<job>.md file BEFORE it is filed.
   Mirrors the runner's refusals (vault estate/mac-queue/run.sh): a missing,
   empty or non-$HOME `repo:` frontmatter line is exit 97, an empty brief is
   exit 98 (backlog 81: a job failed exit 97 without `repo:`, 2026-10-05).

   Interface: macJobProblems(fileText) -> string[] (empty = clean).
   CLI: node mac-job-check.mjs <job file> — exit 0 clean · 1 problem (named on
   stderr) · 2 usage error or unreadable file.                              */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

// The Mac user's home — run.sh requires `repo:` under $HOME; an absolute path is
// accepted only below this (override with JHD_MAC_HOME), as is `~/…`; the bare home is refused.
const MAC_HOME = (process.env.JHD_MAC_HOME || "/Users/jarrad.harvey").replace(/\/+$/, "");
/* DISC-279 (s71: `xcodebuild -version` in a VoiceOver job started Xcode's one-time component install and left
   the iOS 27.0 runtime unusable on the operator's Mac). A job reads versions without side effects. */
export const XCODE_TOOLS = /\b(xcodebuild|softwareupdate)\b/i;
export const NO_BACKGROUND = /no background tasks,? no subagents/i;
/* s83 lesson 6: "npm ci only if missing" kept a stale 0.12.0 checker and the pull job failed 14/30. A line that installs
   conditionally on node_modules or the dependency being there already is refused; a reinstall job says `npm ci` outright. */
export const CONDITIONAL_INSTALL = (() => {
  const inst = String.raw`npm (?:ci|install|i)\b`;
  const cond = String.raw`(?:only if|unless|when|if)\b`;
  const gone = String.raw`(?:missing|absent|not (?:already )?(?:installed|present)|(?:does ?n[o']t|doesn't) exist|no node_modules)\b`;
  const clause = String.raw`(?:(?!\.\s)[^\n])*`; // stays inside one sentence
  return new RegExp([
    `${inst}(?:\\s+-\\S+)*\`?\\s+${cond}${clause}${gone}`, // "npm ci only if node_modules is missing", "\`npm ci\` if the dependency is not installed"
    `${cond}${clause}${gone}${clause}(?:,\\s*(?:then\\s+)?|\\s+then\\s+)(?:run\\s+)?\`?${inst}`, // "If node_modules does not exist, run npm ci", "If node_modules is absent then npm ci"
    String.raw`-d\s+\S*node_modules\b[^\n]*\bnpm (?:ci|install|i)\b`, // "[ -d node_modules ] || npm ci"
  ].join("|"), "i");
})();

// s106 ruling (DISC-348): an approved Mac job runs on battery; it records `pmset -g batt` and labels its numbers "on battery".
export const PMSET_RECORD = /pmset\s+-g\s+batt/i;
export const BATTERY_LABEL = /on battery/i;
export const BATTERY_STOP = /(?<!\b(?:not|never|don't|dont)\s+)\bstop\b[^.\n]*\bbattery\b|\bbattery\b[^.\n]*(?<!\b(?:not|never|don't|dont)\s+)\bstop\b/i;
/* DISC-404 (HARD-RULES 25; a laptop check ran an hour and returned nothing, 28 Nov): a job names a time cap inside itself
   (the Mac has no `timeout`; Remote Control has no built-in cap) and always writes its report, even when it stops early or times out. */
export const TIME_CAP = /\balarm\W{0,2}\d+|\btime[- ]?cap\b[^.\n]*\d+\s*(?:s|secs?|seconds?|m|mins?|minutes?|h|hours?)\b/i;
export const REPORT_PLACE = /Drop-outbox\//;
export const REPORT_ALWAYS = /\breport\b[^.\n]*\b(?:even (?:if|when)|whether|regardless)\b[^.\n]*\b(?:stops? early|times? out|timed out|timeout|fails?|capped|hits? the cap)\b/i;
// A "PART n" line opens a section; it is empty when only blank or `---` lines precede the next PART line or the end.
function emptyParts(body) {
  const out = [];
  let open = null, filled = false;
  const close = () => { if (open && !filled) out.push(open); };
  for (const l of body.split("\n")) {
    const m = l.match(/^\W*(PART \d+)\b/);
    if (m) { close(); open = m[1]; filled = false; } else if (l.trim() && l.trim() !== "---") filled = true;
  }
  close();
  return out;
}

export function macJobProblems(text) {
  const t = String(text);
  // run.sh parses with awk `/^---$/` — a CRLF file has no frontmatter to it (exit 97).
  if (t.includes("\r")) return ["CRLF line endings: the runner reads no frontmatter (exit 97); save with LF"];
  const lines = t.split("\n");
  const fences = [];
  lines.forEach((l, i) => { if (l === "---") fences.push(i); });
  if (lines[0] !== "---" || fences.length < 2)
    return ["no frontmatter block (a job opens with --- … --- carrying repo:)"];
  // run.sh: first `repo:` line between the first and second fence, `repo:` + spaces only (a tab is kept).
  const head = lines.slice(1, fences[1]);
  const line = head.find((l) => l.startsWith("repo:"));
  const repo = line === undefined ? "" : line.replace(/^repo:[ ]*/, "").replace(/["']/g, "");
  const problems = [];
  if (!repo.trim()) problems.push("repo: line missing or empty (runner exit 97)");
  // run.sh expands a leading `~` to $HOME, then requires `$HOME/*`: the bare home itself is refused.
  else if (!(repo.startsWith("~/") || repo.startsWith(MAC_HOME + "/")))
    problems.push(`repo: '${repo}' is not under $HOME (a path below ~/ or ${MAC_HOME}/, not the home itself; runner exit 97)`);
  // run.sh brief: every line after the first fence pair, minus any `---` line.
  const body = lines.slice(fences[1] + 1).filter((l) => l !== "---").join("\n");
  if (!body.trim()) problems.push("empty brief (runner exit 98)");
  else if (!NO_BACKGROUND.test(body))
    problems.push('brief lacks "no background tasks, no subagents" (a headless job that backgrounds work is killed at the 600 s ceiling)');
  else if (BATTERY_STOP.test(body))
    problems.push('brief stops on battery: an approved Mac job is not blocked by battery (s106); record pmset, label "on battery", run');
  else if (!PMSET_RECORD.test(body))
    problems.push('brief lacks the power record (`pmset -g batt` in the report): numbers need their power state');
  else if (!BATTERY_LABEL.test(body))
    problems.push('brief lacks the "on battery" label (label numbers "on battery" when pmset shows battery power, and run)');
  if (body.trim() && !TIME_CAP.test(body))
    problems.push("brief names no time cap: cap the job inside itself (`perl -e 'alarm 600; exec @ARGV' …`, the Mac has no `timeout`) or write \"Time cap: N minutes\" (DISC-404, HARD-RULES 25: a laptop check ran an hour and returned nothing)");
  if (body.trim() && !(REPORT_PLACE.test(body) && REPORT_ALWAYS.test(body)))
    problems.push("brief does not promise a report on every exit: name ~/JHD/Drop-outbox/<job>/ and say the report is written even if the job stops early or times out (DISC-404, HARD-RULES 25)");
  for (const part of emptyParts(body)) problems.push(`${part} has no body: a PART heading must be followed by its steps before the next PART or the end`);
  if (CONDITIONAL_INSTALL.test(body))
    problems.push("brief installs only if node_modules or the dependency is missing: a stale install stays in place (s83: a 0.12.0 checker left from an earlier install failed the pull job 14/30). Say npm ci outright");
    // s112/s118: Drop is the operator's intake only. A job writes scratch to ~/JHD/mac-jobs/<job>/ and reports to ~/JHD/Drop-outbox/<job>/.
  const drop = body.split("\n").find((l) => /JHD\/Drop(?![\w-])/.test(l) && !/\bread[- ]only\b|\breads?\b/i.test(l));
  if (drop)
    problems.push("brief names ~/JHD/Drop as a place to write: Drop is the operator's intake only (s112, s118; a job's frames filled it and the sync ran 16 hours). Scratch goes in ~/JHD/mac-jobs/<job>/, reports in ~/JHD/Drop-outbox/<job>/");
  // purpose: xcode in the frontmatter marks a job that is for Xcode or system updates; any other job may not name them.
  const forXcode = head.some((l) => /^purpose:[ ]*xcode\s*$/i.test(l));
  const tool = body.match(XCODE_TOOLS);
  if (tool && !forXcode)
    problems.push(`brief runs ${tool[1]}: it changes the machine (s71: xcodebuild -version started Xcode's component install and broke the iOS 27.0 runtime). Read versions with plutil/defaults on the app's Info.plist or xcrun simctl list runtimes, or add "purpose: xcode" to the frontmatter if the job is for that (DISC-279)`);
  return problems;
}

/* DISC-233: the runner claims `queue/mac/pending/` on origin/main AND every origin/claude/* branch, so a
   job filed to pending/ from a review branch runs before its review PR merges. On any checkout that is
   not main, a job belongs in `queue/mac/review/` until the PR merges (MAC-JOBS.md). */
export function macJobPathProblems(file, branch) {
  // Absolute first: a relative `queue/mac/pending/j.md` has no leading slash and used to be skipped (DISC-258).
  const abs = resolve(String(file)).replace(/\\/g, "/");
  if (!/\/queue\/mac\/pending\/[^/]+$/.test(abs)) return [];
  if (branch === "main") return [];
  // Only a readable main passes: a detached HEAD or an unreadable checkout counts as not-main.
  const where = !branch || branch === "HEAD" ? "a checkout whose branch is unreadable (detached HEAD or not a git checkout)" : `branch '${branch}'`;
  return [`filed in queue/mac/pending/ on ${where}: the runner claims it before its review PR merges; file it in queue/mac/review/: the runner reads review/ on main, so merging its PR is the go (DISC-233, s83)`];
}

function branchOf(file) {
  try { return execFileSync("git", ["-C", dirname(file), "symbolic-ref", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; }
}

function main() {
  const file = process.argv[2];
  if (!file || !existsSync(file)) {
    console.error(`mac-job-check: cannot read ${file}`);
    process.exit(2);
  }
  const problems = [...macJobProblems(readFileSync(file, "utf8")), ...macJobPathProblems(file, branchOf(file))];
  for (const p of problems) console.error(`mac-job-check: ${file}: ${p}`);
  process.exit(problems.length ? 1 : 0);
}

if (process.argv[1] && process.argv[1].endsWith("mac-job-check.mjs")) main();
