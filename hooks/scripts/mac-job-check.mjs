#!/usr/bin/env node
/* mac-job-check — lints a queue/mac/pending/<job>.md file BEFORE it is filed.
   Mirrors the runner's refusals (vault estate/mac-queue/run.sh): a missing,
   empty or non-$HOME `repo:` frontmatter line is exit 97, an empty brief is
   exit 98 (backlog 81: a job failed exit 97 without `repo:`, 2026-10-05).
   What a job promises is declared in its frontmatter and read by key, never
   from the brief's wording (skills/routing/references/MAC-JOBS.md):
     repo: <path under ~/>              where the runner starts it
     outbox: ~/JHD/Drop-outbox/<job>/   where its report goes, on every exit (DISC-404; never ~/JHD/Drop, s112)
     time-cap-minutes: <N>              the cap the job holds itself to (DISC-404; the Mac has no `timeout`)
     battery: record                    it records `pmset -g batt`, labels its numbers and runs (s106, DISC-348)
     purpose: xcode                     optional: the job is for Xcode or system updates (DISC-279)
   The brief is checked for structure only: not empty, no PART heading without steps.

   Interface: macJobProblems(fileText) -> string[] (empty = clean).
   CLI: node mac-job-check.mjs <job file> — exit 0 clean · 1 problem (named on
   stderr) · 2 usage error or unreadable file.                              */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

// The Mac user's home — run.sh requires `repo:` under $HOME; an absolute path is
// accepted only below this (override with JHD_MAC_HOME), as is `~/…`; the bare home is refused.
const MAC_HOME = (process.env.JHD_MAC_HOME || "/Users/jarrad.harvey").replace(/\/+$/, "");
const OUTBOX = ["~/JHD/Drop-outbox/", `${MAC_HOME}/JHD/Drop-outbox/`];
/* DISC-279 (s71: `xcodebuild -version` in a VoiceOver job started Xcode's one-time component install and left
   the iOS 27.0 runtime unusable on the operator's Mac). A job reads versions without side effects. */
export const XCODE_TOOLS = /\b(xcodebuild|softwareupdate)\b/i;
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
  // A key's value: the first `key:` line of the frontmatter, spaces and quotes dropped; "" when absent.
  const value = (key) => { const l = head.find((x) => x.startsWith(`${key}:`)); return l === undefined ? "" : l.slice(key.length + 1).replace(/^[ ]*/, "").replace(/["']/g, ""); };
  const repo = value("repo");
  const problems = [];
  if (!repo.trim()) problems.push("repo: line missing or empty (runner exit 97)");
  // run.sh expands a leading `~` to $HOME, then requires `$HOME/*`: the bare home itself is refused.
  else if (!(repo.startsWith("~/") || repo.startsWith(MAC_HOME + "/")))
    problems.push(`repo: '${repo}' is not under $HOME (a path below ~/ or ${MAC_HOME}/, not the home itself; runner exit 97)`);
  const outbox = value("outbox").trim();
  if (!OUTBOX.some((root) => outbox.startsWith(root) && outbox.length > root.length))
    problems.push(`outbox: ${outbox ? `'${outbox}' is not` : "line missing or empty; it names"} a folder under ~/JHD/Drop-outbox/<job>/: the job writes its report there on every exit, finished, stopped early or timed out (DISC-404, HARD-RULES 25), and never to ~/JHD/Drop, the operator's intake (s112, s118)`);
  const cap = value("time-cap-minutes").trim();
  if (!/^[1-9]\d*$/.test(cap))
    problems.push(`time-cap-minutes: ${cap ? `'${cap}' is not` : "line missing or empty; it is"} a whole number of minutes above zero: the job caps itself (\`perl -e 'alarm <seconds>; exec @ARGV' …\`, the Mac has no \`timeout\`) and reports at the cap (DISC-404: a laptop check ran an hour and returned nothing)`);
  const battery = value("battery").trim();
  if (battery !== "record")
    problems.push(`battery: ${battery ? `'${battery}' is not` : "line missing or empty; it is"} \`battery: record\`: an approved Mac job is never blocked by power; it records \`pmset -g batt\` in its report, labels its numbers "on battery" and runs (s106, DISC-348)`);
  // run.sh brief: every line after the first fence pair, minus any `---` line.
  const body = lines.slice(fences[1] + 1).filter((l) => l !== "---").join("\n");
  if (!body.trim()) problems.push("empty brief (runner exit 98)");
  for (const part of emptyParts(body)) problems.push(`${part} has no body: a PART heading must be followed by its steps before the next PART or the end`);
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
