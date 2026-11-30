// Run: node --test hooks/scripts/mac-job-check.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { macJobProblems } from "./mac-job-check.mjs";

const job = (fm, body = "You ARE the job. No background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\n") => `---\n${fm}\n---\n${body}`;

test("a job with a repo: line under /Users or ~ is clean", () => {
  assert.deepEqual(macJobProblems(job("repo: /Users/jarrad.harvey/JHD/hoverboard/main")), []);
  assert.deepEqual(macJobProblems(job("from: x\nrepo: ~/JHD/vault/main")), []);
  assert.deepEqual(macJobProblems(job('repo: "~/a/b"')), []);
});

test("a missing, empty or non-home repo: is named (runner exit 97)", () => {
  assert.match(macJobProblems(job("from: x"))[0], /repo:/);
  assert.match(macJobProblems(job("repo:"))[0], /repo:/);
  assert.match(macJobProblems(job("repo: /tmp/x"))[0], /under \$HOME/);
  assert.match(macJobProblems("no frontmatter at all")[0], /frontmatter/);
});

test("an empty brief is named (runner exit 98)", () => {
  assert.match(macJobProblems(job("repo: ~/x", "  \n"))[0], /empty brief/);
});

test("repo: is held to run.sh's rule: ~ or the Mac home only; CRLF and tab are named", () => {
  assert.match(macJobProblems(job("repo: /home/user/x"))[0], /under \$HOME/);
  assert.match(macJobProblems(job("repo: /Users/other/x"))[0], /under \$HOME/);
  assert.match(macJobProblems(job("repo:\t~/x"))[0], /under \$HOME/);
  assert.match(macJobProblems(job("repo: ~/x").replace(/\n/g, "\r\n"))[0], /CRLF/);
});

test("a body of only --- is an empty brief (run.sh drops --- lines)", () => {
  assert.match(macJobProblems(job("repo: ~/x", "---\n"))[0], /empty brief/);
});

test("a brief must say no background tasks, no subagents (600 s ceiling)", () => {
  assert.match(macJobProblems(job("repo: ~/x", "You ARE the job.\n"))[0], /no background tasks/);
});

test("DISC-279: xcodebuild or softwareupdate in a job is named unless the job is purpose: xcode", () => {
  const body = "No background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\nRun `xcodebuild -version` and report.\n";
  assert.match(macJobProblems(job("repo: ~/x", body))[0], /xcodebuild.*DISC-279/);
  assert.match(macJobProblems(job("repo: ~/x", "No background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\nsudo softwareupdate -l\n"))[0], /softwareupdate/);
  assert.deepEqual(macJobProblems(job("repo: ~/x\npurpose: xcode", body)), []);
});

test("DISC-279: a read-only version read is clean", () => {
  const body = "No background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\nplutil -extract CFBundleShortVersionString raw /Applications/Xcode.app/Contents/Info.plist\nxcrun simctl list runtimes\n";
  assert.deepEqual(macJobProblems(job("repo: ~/x", body)), []);
});

test("CLI exits 0 clean, 1 on a missing repo:, 2 on an unreadable file", () => {
  const script = join(dirname(fileURLToPath(import.meta.url)), "mac-job-check.mjs");
  const d = mkdtempSync(join(tmpdir(), "macjob-"));
  const ok = join(d, "ok.md"), bad = join(d, "bad.md");
  writeFileSync(ok, job("repo: ~/JHD/x"));
  writeFileSync(bad, job("from: x"));
  assert.equal(spawnSync("node", [script, ok]).status, 0);
  assert.equal(spawnSync("node", [script, bad]).status, 1);
  assert.equal(spawnSync("node", [script, join(d, "nope.md")]).status, 2);
});

// DISC-233: the runner claims pending/ on origin/main AND every claude/* branch, so a job filed to
// pending/ from a review branch runs before its review PR merges. A job under a review branch's
// checkout belongs in queue/mac/review/ until the PR merges.
import { macJobPathProblems } from "./mac-job-check.mjs";

test("DISC-233: a pending/ job on a checkout that is not main is refused; on main, or in review/, it is clean", () => {
  const p = "/v/queue/mac/pending/job.md";
  assert.match(macJobPathProblems(p, "claude/foo")[0], /queue\/mac\/review\//);
  assert.deepEqual(macJobPathProblems(p, "main"), []);
  assert.deepEqual(macJobPathProblems("/v/queue/mac/review/job.md", "claude/foo"), []);
  assert.deepEqual(macJobPathProblems("/elsewhere/job.md", "claude/foo"), []);
});

test("DISC-233: the CLI applies the path check using the file's git branch", () => {
  const execFileSync = execFileSyncImpl;
  const dir = mkdtempSync(join(tmpdir(), "macjob-"));
  execFileSync("git", ["init", "-q", "-b", "claude/review-x", dir]);
  const pending = join(dir, "queue/mac/pending");
  execFileSync("mkdir", ["-p", pending]);
  const f = join(pending, "j.md");
  writeFileSync(f, job("repo: ~/a/b"));
  const r = spawnSync(process.execPath, [fileURLToPath(new URL("./mac-job-check.mjs", import.meta.url)), f], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /review\//);
});
import { execFileSync as execFileSyncImpl } from "node:child_process";

// DISC-258 amber 1 (review of #138): the path check skipped a relative path (no leading slash) and
// let an unreadable branch (detached HEAD, no git) through. Both are refused now; only a readable main passes.
test("DISC-258: a relative pending/ path is checked, and a detached or unreadable branch is refused", () => {
  assert.match(macJobPathProblems("queue/mac/pending/j.md", "claude/foo")[0], /review\//, "relative path");
  assert.match(macJobPathProblems("/v/queue/mac/pending/j.md", "")[0], /unreadable|detached/i, "unknown branch");
  assert.match(macJobPathProblems("/v/queue/mac/pending/j.md", "HEAD")[0], /unreadable|detached/i, "detached HEAD");
  assert.deepEqual(macJobPathProblems("queue/mac/pending/j.md", "main"), []);
  assert.deepEqual(macJobPathProblems("queue/mac/review/j.md", ""), [], "review/ is always fine");
});

test("DISC-258: the CLI refuses a pending/ job in a detached-HEAD checkout", () => {
  const dir = mkdtempSync(join(tmpdir(), "macjob-det-"));
  execFileSyncImpl("git", ["init", "-q", "-b", "main", dir]);
  execFileSyncImpl("git", ["-C", dir, "-c", "user.email=t@e.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "i"]);
  execFileSyncImpl("git", ["-C", dir, "checkout", "-q", "--detach"]);
  execFileSyncImpl("mkdir", ["-p", join(dir, "queue/mac/pending")]);
  const f = join(dir, "queue/mac/pending/j.md");
  writeFileSync(f, job("repo: ~/a/b"));
  const r = spawnSync(process.execPath, [fileURLToPath(new URL("./mac-job-check.mjs", import.meta.url)), f], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /detached|unreadable/i);
});

// s83 lesson 2: the runner reads review/ on main within minutes of the merge; nothing moves a job to pending/. The refusal must
// not promise a move, and must say that merging is the go.
test("s83 2: the pending/-on-a-branch refusal names merging as the go and promises no move to pending/", () => {
  const msg = macJobPathProblems("/v/queue/mac/pending/j.md", "claude/foo")[0];
  assert.match(msg, /queue\/mac\/review\//);
  assert.doesNotMatch(msg, /moves it to pending|git mv/);
  assert.match(msg, /merging its PR is the go/);
});

// s83 lesson 6: "npm ci only if missing" left a 0.12.0 checker from an earlier install in place and the pull job failed 14/30.
// A reinstall job says `npm ci` outright.
test("s83 6: a brief that runs npm ci only if node_modules or the dependency is missing is named; a plain npm ci is clean", () => {
  const bad = [
    "Run npm ci only if node_modules is missing.\nNo background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.",
    "If node_modules does not exist, run `npm ci`.\nNo background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.",
    "[ -d node_modules ] || npm ci\nNo background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.",
    "Install with npm ci when the checker is absent.\nNo background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.",
    "test -d node_modules || npm install\nNo background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.",
  ];
  for (const body of bad) assert.match(macJobProblems(job("repo: ~/a/b", body))[0], /npm ci outright/, body);
  assert.deepEqual(macJobProblems(job("repo: ~/a/b", "Run `npm ci` in the clone.\nNo background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\n")), []);
  assert.deepEqual(macJobProblems(job("repo: ~/a/b", "Clone fresh, then npm ci.\nIf the test fails, report it. No background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\n")), []);
  // s84 (review of #201): a condition that does not guard the install is not a conditional install.
  for (const body of [
    "Run `npm ci`. If package-lock.json is missing, stop and report.",
    "Run npm ci. If the install fails because a package is missing from the registry, report it.",
    "Clone fresh. If the commit is missing from the remote, stop. Then run npm ci and npm test.",
  ]) assert.deepEqual(macJobProblems(job("repo: ~/a/b", body + "\nNo background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\n")), [], body);
});

// s84 amber (review of #202): a backtick-quoted command and a "then" joiner are the same guarded install.
test("s84 amber: a backtick-quoted guarded npm ci and an \"absent then npm ci\" are named; the review's clean phrasings stay clean", () => {
  const bad = [
    "Run `npm ci` only if node_modules is missing.",
    "Run `npm ci` if the dependency is not installed.",
    "If node_modules is absent then npm ci",
  ];
  for (const body of bad) assert.match(macJobProblems(job("repo: ~/a/b", body + "\nNo background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\n"))[0], /npm ci outright/, body);
  for (const body of [
    "Run npm ci, then npm test. If the lockfile is missing, stop.",
    "Run npm ci. If the job fails because a font is missing, report it.",
    "If the screenshot is missing, report it. Then run npm ci.",
    "Run npm ci; when it finishes, report if any file is missing.",
    "Run npm ci. When the test output is missing, say so.",
  ]) assert.deepEqual(macJobProblems(job("repo: ~/a/b", body + "\nNo background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\n")), [], body);
});

test("a PART heading with no body after it is named; a filled PART passes", () => {
  const intro = "No background tasks, no subagents. Record `pmset -g batt` in your report; on battery, label your numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\n";
  assert.match(macJobProblems(job("repo: ~/x", `${intro}\nPART 1 (measure the wave)\n`))[0], /PART 1.*no body/);
  assert.match(macJobProblems(job("repo: ~/x", `${intro}\nPART 1 (a)\nrun it\n\nPART 2 (b)\n---\n`))[0], /PART 2.*no body/);
  assert.deepEqual(macJobProblems(job("repo: ~/x", `${intro}\nPART 1 (a)\nrun it\n\nPART 2 (b)\nreport it\n`)), []);
});

test("a job without the pmset record and the on-battery label is named", () => {
  assert.match(macJobProblems(job("repo: ~/x", "No background tasks, no subagents. Do the thing.\n"))[0], /pmset/);
  assert.match(macJobProblems(job("repo: ~/x", "No background tasks, no subagents. Record `pmset -g batt` in your report.\n"))[0], /on battery/);
});

// s106 ruling: an approved Mac job is not blocked by battery.
test("a job that still stops on battery is named; the record-and-run rule is clean", () => {
  const stop = "No background tasks, no subagents. Stop if `pmset -g batt` shows battery power: run nothing.\n";
  assert.match(macJobProblems(job("repo: ~/x", stop)).join("\n"), /not blocked by battery/);
  const ok = "No background tasks, no subagents. Record `pmset -g batt`; on battery, label numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\n";
  assert.deepEqual(macJobProblems(job("repo: ~/x", ok)), []);
});

// DISC-376: a negated "stop on battery" is the compliant rule, not a stop rule.
test("a negated stop-on-battery line passes; real stop rules still flag", () => {
  const intro = "No background tasks, no subagents. Record `pmset -g batt`; on battery, label numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\n";
  for (const line of ["Do not stop on battery.", "Never stop on battery", "don't stop on battery", "Do NOT stop on battery."])
    assert.deepEqual(macJobProblems(job("repo: ~/x", intro + line + "\n")), [], line);
  for (const line of ["If on battery, stop", "stop and report on battery", "Stop on battery."])
    assert.match(macJobProblems(job("repo: ~/x", intro + line + "\n")).join("\n"), /not blocked by battery/, line);
});

test("a brief naming ~/JHD/Drop/ as a place to write is named; Drop-outbox and mac-jobs are clean", () => {
  const base = "You ARE the job. No background tasks, no subagents. Record `pmset -g batt`; on battery, label numbers on battery and run. Cap the job: perl -e 'alarm 600; exec @ARGV' ...; write the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\n";
  for (const bad of ["Write frames to ~/JHD/Drop/hb409/.", "Output folder: /Users/jarrad.harvey/JHD/Drop/probe"]) {
    assert.match(macJobProblems(job("repo: ~/x", base + bad)).join("\n"), /Drop/);
  }
  for (const ok of ["Report to ~/JHD/Drop-outbox/hb409/.", "Scratch in ~/JHD/mac-jobs/hb409/.", "Reads ~/JHD/Drop/media/ (read only)."]) {
    assert.deepEqual(macJobProblems(job("repo: ~/x", base + ok)), [], ok);
  }
});

// DISC-404 (HARD-RULES 25): a laptop job names a time cap and always reports back, even when it stops early or times out.
test("DISC-404: a brief with no time cap is named; an alarm line or a stated time cap is clean", () => {
  const base = "No background tasks, no subagents. Record `pmset -g batt`; on battery, label numbers on battery and run.\nWrite the report to ~/JHD/Drop-outbox/job/ even if the job stops early or times out.\n";
  assert.match(macJobProblems(job("repo: ~/x", base)).join("\n"), /time cap/);
  assert.deepEqual(macJobProblems(job("repo: ~/x", base + "Cap the job: `perl -e 'alarm 600; exec @ARGV' npm test`.\n")), []);
  assert.deepEqual(macJobProblems(job("repo: ~/x", base + "Time cap: 10 minutes.\n")), []);
  assert.match(macJobProblems(job("repo: ~/x", base + "Time cap: be quick.\n")).join("\n"), /time cap/);
});

test("DISC-404: a brief that does not promise a report on early stop or timeout is named", () => {
  const base = "No background tasks, no subagents. Record `pmset -g batt`; on battery, label numbers on battery and run.\nCap the job: `perl -e 'alarm 600; exec @ARGV' npm test`.\n";
  assert.match(macJobProblems(job("repo: ~/x", base)).join("\n"), /report/);
  assert.match(macJobProblems(job("repo: ~/x", base + "Report to ~/JHD/Drop-outbox/job/.\n")).join("\n"), /report/);
  assert.match(macJobProblems(job("repo: ~/x", base + "Always report, even if it times out.\n")).join("\n"), /Drop-outbox/);
  assert.match(macJobProblems(job("repo: ~/x", base + "Report to ~/JHD/Drop-outbox/job/. Always run the tests, fail loudly.\n")).join("\n"), /report/);
  assert.deepEqual(macJobProblems(job("repo: ~/x", "No background tasks, no subagents. Record `pmset -g batt`; on battery, label numbers on battery and run.\nperl -e 'alarm(600)' npm test\nWrite the report to ~/JHD/Drop-outbox/job/ even if it times out.\n")), []);
  assert.deepEqual(macJobProblems(job("repo: ~/x", base + "Report to ~/JHD/Drop-outbox/job/ whether the job finishes, fails or times out.\n")), []);
});
