// merge-after-review — the parent's manual merge chain, mechanised
// (`scripts-not-agents`, 2026-09-22). Pure-logic tests for the refusal gate
// plus full runs against a scratch git repo (bare remote + clone) with a
// stubbed `gh` on PATH — never a real GitHub call.
// Run: node --test hooks/scripts/merge-after-review.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, canMerge, gateRunTail, notesOnly } from "./merge-after-review.mjs";

const scriptPath = fileURLToPath(new URL("./merge-after-review.mjs", import.meta.url));

test("parseArgs reads --pr, --repo, --dry-run, --then-build", () => {
  const args = parseArgs(["--pr", "owner/repo#9", "--repo", "/r", "--dry-run", "--then-build"]);
  assert.equal(args.pr, "owner/repo#9");
  assert.equal(args.repo, "/r");
  assert.equal(args.dryRun, true);
  assert.equal(args.thenBuild, true);
});

test("canMerge allows all-SUCCESS + MERGEABLE", () => {
  const status = { statusCheckRollup: [{ conclusion: "SUCCESS" }, { conclusion: "SUCCESS" }], mergeable: "MERGEABLE" };
  assert.equal(canMerge(status).ok, true);
});

test("canMerge refuses when any check is not SUCCESS", () => {
  const status = { statusCheckRollup: [{ conclusion: "SUCCESS" }, { conclusion: "FAILURE" }], mergeable: "MERGEABLE" };
  const verdict = canMerge(status);
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /FAILURE/);
});

test("canMerge refuses when mergeable is not MERGEABLE", () => {
  const status = { statusCheckRollup: [{ conclusion: "SUCCESS" }], mergeable: "CONFLICTING" };
  const verdict = canMerge(status);
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /CONFLICTING/);
});

test("canMerge refuses an empty rollup — nothing to prove green against", () => {
  const status = { statusCheckRollup: [], mergeable: "MERGEABLE" };
  const verdict = canMerge(status);
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /nothing to prove green/);
  assert.match(verdict.reason, /gate-run: PASS\|FAIL sha=<40-hex head sha> exit=<n>/); // names the one tail format
});

// --- gate-run tail (ruling no-paid-github, 2026-10-08) -----------------------
const SHA = "a".repeat(40);
const TRUSTED = ["owner"];
const tail = (verdict, sha = SHA, exit = 0, { author = "owner", exitText = String(exit), fence = "# fail 0" } = {}) => ({
  author: { login: author },
  body: `<!-- gate-run-tail -->\ngate-run: ${verdict} sha=${sha} exit=${exitText} cmd=pnpm test\n\`\`\`\n${fence}\n\`\`\``,
});

test("gateRunTail reads a PASS tail on the head sha, latest comment wins", () => {
  assert.equal(gateRunTail([tail("PASS")], SHA, TRUSTED).verdict, "PASS");
  assert.equal(gateRunTail([tail("PASS"), tail("FAIL", SHA, 1)], SHA, TRUSTED).verdict, "FAIL");
});

test("gateRunTail ignores a tail for another sha, a missing marker, or PASS with nonzero exit", () => {
  assert.equal(gateRunTail([tail("PASS", "b".repeat(40))], SHA, TRUSTED), null);
  assert.equal(gateRunTail([{ body: `gate-run: PASS sha=${SHA} exit=0` }], SHA, TRUSTED), null);
  assert.equal(gateRunTail([tail("PASS", SHA, 2)], SHA, TRUSTED).verdict, "FAIL");
});

test("canMerge: a passing head-sha tail makes an empty or failed GitHub rollup non-blocking", () => {
  for (const statusCheckRollup of [[], [{ conclusion: "FAILURE" }]]) {
    const v = canMerge({ statusCheckRollup, mergeable: "MERGEABLE", headRefOid: SHA, trusted: TRUSTED, comments: [tail("PASS")] });
    assert.equal(v.ok, true);
  }
});

test("canMerge: a passing tail does not override a conflicting PR", () => {
  const v = canMerge({ statusCheckRollup: [], mergeable: "CONFLICTING", headRefOid: SHA, trusted: TRUSTED, comments: [tail("PASS")] });
  assert.equal(v.ok, false);
});

test("canMerge: a FAIL tail on the head sha refuses even with green checks", () => {
  const v = canMerge({ statusCheckRollup: [{ conclusion: "SUCCESS" }], mergeable: "MERGEABLE", headRefOid: SHA, trusted: TRUSTED, comments: [tail("FAIL", SHA, 1)] });
  assert.equal(v.ok, false);
  assert.match(v.reason, /gate-run/);
});

test("canMerge: a stale tail (other sha) falls back to the rollup rule", () => {
  const v = canMerge({ statusCheckRollup: [], mergeable: "MERGEABLE", headRefOid: SHA, trusted: TRUSTED, comments: [tail("PASS", "b".repeat(40))] });
  assert.equal(v.ok, false);
  assert.match(v.reason, /gate-run tail/);
});

// --- review r1 A1: a tail counts only from a trusted author, with an anchored
// exit and a clean fence ---------------------------------------------------
test("A1: a PASS tail from a stranger does not count", () => {
  assert.equal(gateRunTail([tail("PASS", SHA, 0, { author: "rando" })], SHA, TRUSTED), null);
  assert.equal(gateRunTail([{ body: tail("PASS").body }], SHA, TRUSTED), null);
  assert.equal(gateRunTail([tail("PASS")], SHA), null, "no trusted list, no tail");
  const v = canMerge({ statusCheckRollup: [], mergeable: "MERGEABLE", headRefOid: SHA, trusted: TRUSTED, comments: [tail("PASS", SHA, 0, { author: "rando" })] });
  assert.equal(v.ok, false);
});

test("A1: a stranger's FAIL cannot veto, a trusted author's tail still wins", () => {
  assert.equal(gateRunTail([tail("PASS"), tail("FAIL", SHA, 1, { author: "rando" })], SHA, TRUSTED).verdict, "PASS");
});

test("A1: exit= is anchored — exit=0abc is not a PASS", () => {
  assert.equal(gateRunTail([tail("PASS", SHA, 0, { exitText: "0abc" })], SHA, TRUSTED), null);
  assert.equal(gateRunTail([tail("PASS", SHA, 0, { exitText: "0" })], SHA, TRUSTED).verdict, "PASS");
});

test("A1: a PASS whose fence holds `# fail 3` reads as FAIL", () => {
  const v = canMerge({ statusCheckRollup: [], mergeable: "MERGEABLE", headRefOid: SHA, trusted: TRUSTED, comments: [tail("PASS", SHA, 0, { fence: "# tests 9\n# fail 3" })] });
  assert.equal(v.ok, false);
  assert.equal(gateRunTail([tail("PASS", SHA, 0, { fence: "# fail 0" })], SHA, TRUSTED).verdict, "PASS");
});

// --- full run: scratch bare remote + clone, stubbed gh ----------------------

function makeBareRemoteAndClone(nameHint) {
  const remoteDir = mkdtempSync(join(tmpdir(), `merge-after-review-remote-${nameHint}-`));
  execFileSync("git", ["init", "-q", "-b", "main", "--bare", remoteDir]);
  const cloneDir = mkdtempSync(join(tmpdir(), `merge-after-review-clone-${nameHint}-`));
  execFileSync("git", ["clone", "-q", remoteDir, cloneDir]);
  execFileSync("git", ["-C", cloneDir, "config", "user.email", "test@example.com"]);
  execFileSync("git", ["-C", cloneDir, "config", "user.name", "test"]);
  execFileSync("git", ["-C", cloneDir, "checkout", "-q", "-b", "main"]);
  writeFileSync(join(cloneDir, "README.md"), "hello\n");
  execFileSync("git", ["-C", cloneDir, "add", "."]);
  execFileSync("git", ["-C", cloneDir, "commit", "-q", "-m", "init"]);
  execFileSync("git", ["-C", cloneDir, "push", "-u", "origin", "main"]);

  // A second clone stands in for "the PR branch already merged upstream" —
  // pushes a commit to origin/main directly, simulating what a real
  // `gh pr merge --squash` would leave behind for this clone to ff-pull.
  const otherCloneDir = mkdtempSync(join(tmpdir(), `merge-after-review-other-${nameHint}-`));
  execFileSync("git", ["clone", "-q", remoteDir, otherCloneDir]);
  execFileSync("git", ["-C", otherCloneDir, "config", "user.email", "test@example.com"]);
  execFileSync("git", ["-C", otherCloneDir, "config", "user.name", "test"]);
  writeFileSync(join(otherCloneDir, "feature.md"), "shipped\n");
  execFileSync("git", ["-C", otherCloneDir, "add", "."]);
  execFileSync("git", ["-C", otherCloneDir, "commit", "-q", "-m", "feature"]);
  execFileSync("git", ["-C", otherCloneDir, "push", "-q", "origin", "main"]);
  const head = execFileSync("git", ["-C", otherCloneDir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  rmSync(otherCloneDir, { recursive: true, force: true });

  return { remoteDir, cloneDir, head };
}

// A reviewer verdict with merge: yes on the stub's head (every-merge-reviewed; #361).
// The head is a real commit in the scratch remote, because the merge reads the change at that head (repo-clean-check).
const reviewed = (head) => ({ headRefOid: head, comments: [{ body: `## Review — round 1 of 2, tier LIGHT, head ${head}\n\n0 red, 0 amber.\n\nmerge: yes`, author: { login: "owner" } }] });

function makeFakeGhBin(binDir, statusJson) {
  const ghPath = join(binDir, "gh");
  writeFileSync(
    ghPath,
    `#!/usr/bin/env bash
sub="$1"; shift
action="$1"; shift
case "$action" in
  view)
    cat <<'JSON'
${statusJson}
JSON
    ;;
  merge)
    echo "$@" > "$(dirname "$0")/merge-args"
    exit 0
    ;;
esac
exit 0
`,
  );
  chmodSync(ghPath, 0o755);
}

test("refuses and exits non-zero when a check is not SUCCESS, never touching the repo", () => {
  const { cloneDir, head } = makeBareRemoteAndClone("refuse");
  const binDir = mkdtempSync(join(tmpdir(), "merge-after-review-bin-"));
  makeFakeGhBin(binDir, JSON.stringify({ statusCheckRollup: [{ conclusion: "FAILURE" }], mergeable: "MERGEABLE" }));
  try {
    assert.throws(() => {
      execFileSync("node", [scriptPath, "--pr", "owner/repo#9", "--repo", cloneDir], {
        encoding: "utf8",
        env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` },
      });
    }, /refused/);
    const branch = execFileSync("git", ["-C", cloneDir, "branch", "--show-current"], { encoding: "utf8" }).trim();
    assert.equal(branch, "main", "a refused merge must not touch the repo's checkout");
  } finally {
    rmSync(cloneDir, { recursive: true, force: true });
    rmSync(binDir, { recursive: true, force: true });
  }
});

test("--dry-run prints the would-merge line and does not call gh pr merge or touch the repo", () => {
  const { cloneDir, head } = makeBareRemoteAndClone("dry");
  const binDir = mkdtempSync(join(tmpdir(), "merge-after-review-bin-"));
  makeFakeGhBin(binDir, JSON.stringify({ statusCheckRollup: [{ conclusion: "SUCCESS" }], mergeable: "MERGEABLE", ...reviewed(head) }));
  try {
    const out = execFileSync("node", [scriptPath, "--pr", "owner/repo#9", "--repo", cloneDir, "--dry-run"], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` },
    });
    assert.match(out, /would squash-merge owner\/repo#9/);
  } finally {
    rmSync(cloneDir, { recursive: true, force: true });
    rmSync(binDir, { recursive: true, force: true });
  }
});

test("full run: all-SUCCESS + MERGEABLE merges via stubbed gh and ff-pulls main", () => {
  const { cloneDir, head } = makeBareRemoteAndClone("full");
  const binDir = mkdtempSync(join(tmpdir(), "merge-after-review-bin-"));
  makeFakeGhBin(binDir, JSON.stringify({ statusCheckRollup: [{ conclusion: "SUCCESS" }], mergeable: "MERGEABLE", ...reviewed(head) }));
  try {
    const out = execFileSync("node", [scriptPath, "--pr", "owner/repo#9", "--repo", cloneDir], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` },
    });
    assert.match(out, /merged owner\/repo#9, main fast-forwarded, worktrees pruned/);
    assert.equal(readFileSync(join(cloneDir, "feature.md"), "utf8"), "shipped\n");
    assert.match(readFileSync(join(binDir, "merge-args"), "utf8"), new RegExp(`--match-head-commit ${head}`), "the merge lands only the head whose verdict was read");
  } finally {
    rmSync(cloneDir, { recursive: true, force: true });
    rmSync(binDir, { recursive: true, force: true });
  }
});

test("a verdict posted as a PR review (gh --json reviews) is enough to merge (#108 RED-1)", () => {
  const { cloneDir, head } = makeBareRemoteAndClone("review");
  const binDir = mkdtempSync(join(tmpdir(), "merge-after-review-bin-"));
  makeFakeGhBin(binDir, JSON.stringify({ statusCheckRollup: [{ conclusion: "SUCCESS" }], mergeable: "MERGEABLE", headRefOid: head, comments: [], reviews: [{ ...reviewed(head).comments[0], submittedAt: "2026-10-18T15:15:13Z" }] }));
  try {
    const out = execFileSync("node", [scriptPath, "--pr", "owner/repo#9", "--repo", cloneDir], { encoding: "utf8", env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` } });
    assert.match(out, /merged owner\/repo#9/);
  } finally {
    rmSync(cloneDir, { recursive: true, force: true });
    rmSync(binDir, { recursive: true, force: true });
  }
});

test("green + MERGEABLE with no reviewer verdict on the head is refused and never merges (#361)", () => {
  const { cloneDir, head } = makeBareRemoteAndClone("unreviewed");
  const binDir = mkdtempSync(join(tmpdir(), "merge-after-review-bin-"));
  makeFakeGhBin(binDir, JSON.stringify({ statusCheckRollup: [{ conclusion: "SUCCESS" }], mergeable: "MERGEABLE", headRefOid: head, comments: [] }));
  try {
    const r = spawnSync("node", [scriptPath, "--pr", "owner/repo#9", "--repo", cloneDir], { encoding: "utf8", env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /refused — no reviewer verdict with merge: yes on head [0-9a-f]{7}/);
    assert.equal(existsSync(join(cloneDir, "feature.md")), false);
  } finally {
    rmSync(cloneDir, { recursive: true, force: true });
    rmSync(binDir, { recursive: true, force: true });
  }
});

// --- law: bare + worktrees layout (2026-09-22-scripts-not-agents § Layout) -

function makeBareLayoutRepoAndUpstreamPush(nameHint) {
  const remoteDir = mkdtempSync(join(tmpdir(), `merge-after-review-blremote-${nameHint}-`));
  execFileSync("git", ["init", "-q", "-b", "main", "--bare", remoteDir]);
  const root = mkdtempSync(join(tmpdir(), `merge-after-review-blroot-${nameHint}-`));
  execFileSync("git", ["init", "-q", "-b", "main", "--bare", join(root, ".bare")]);
  execFileSync("git", ["-C", join(root, ".bare"), "remote", "add", "origin", remoteDir]);
  execFileSync("git", ["--git-dir", join(root, ".bare"), "worktree", "add", "-b", "main", join(root, "main")]);
  const mainDir = join(root, "main");
  execFileSync("git", ["-C", mainDir, "config", "user.email", "test@example.com"]);
  execFileSync("git", ["-C", mainDir, "config", "user.name", "test"]);
  writeFileSync(join(mainDir, "README.md"), "hello\n");
  execFileSync("git", ["-C", mainDir, "add", "."]);
  execFileSync("git", ["-C", mainDir, "commit", "-q", "-m", "init"]);
  execFileSync("git", ["-C", mainDir, "push", "-u", "origin", "main"]);

  // Stands in for "the PR branch already merged upstream" — a second clone
  // pushes a commit directly to origin/main.
  const otherCloneDir = mkdtempSync(join(tmpdir(), `merge-after-review-blother-${nameHint}-`));
  execFileSync("git", ["clone", "-q", remoteDir, otherCloneDir]);
  execFileSync("git", ["-C", otherCloneDir, "config", "user.email", "test@example.com"]);
  execFileSync("git", ["-C", otherCloneDir, "config", "user.name", "test"]);
  writeFileSync(join(otherCloneDir, "feature.md"), "shipped\n");
  execFileSync("git", ["-C", otherCloneDir, "add", "."]);
  execFileSync("git", ["-C", otherCloneDir, "commit", "-q", "-m", "feature"]);
  execFileSync("git", ["-C", otherCloneDir, "push", "-q", "origin", "main"]);
  const head = execFileSync("git", ["-C", otherCloneDir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  rmSync(otherCloneDir, { recursive: true, force: true });

  return { root, mainDir, head };
}

test("law: bare-layout repo — ff-pulls the main worktree, never checks a branch out inside it", () => {
  const { root, mainDir, head } = makeBareLayoutRepoAndUpstreamPush("full");
  const binDir = mkdtempSync(join(tmpdir(), "merge-after-review-blbin-"));
  makeFakeGhBin(binDir, JSON.stringify({ statusCheckRollup: [{ conclusion: "SUCCESS" }], mergeable: "MERGEABLE", ...reviewed(head) }));
  try {
    const out = execFileSync("node", [scriptPath, "--pr", "owner/repo#9", "--repo", root], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` },
    });
    assert.match(out, /merged owner\/repo#9, main fast-forwarded, worktrees pruned/);
    assert.equal(readFileSync(join(mainDir, "feature.md"), "utf8"), "shipped\n");
    const branch = execFileSync("git", ["-C", mainDir, "branch", "--show-current"], { encoding: "utf8" }).trim();
    assert.equal(branch, "main", "main worktree must never be switched off main");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(binDir, { recursive: true, force: true });
  }
});

test("law: bare-layout repo — a --repo entry ending in /main normalises to the repo root", () => {
  const { root, mainDir, head } = makeBareLayoutRepoAndUpstreamPush("normalise");
  const binDir = mkdtempSync(join(tmpdir(), "merge-after-review-blbin2-"));
  makeFakeGhBin(binDir, JSON.stringify({ statusCheckRollup: [{ conclusion: "SUCCESS" }], mergeable: "MERGEABLE", ...reviewed(head) }));
  try {
    const out = execFileSync("node", [scriptPath, "--pr", "owner/repo#9", "--repo", mainDir], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` },
    });
    assert.match(out, /merged owner\/repo#9, main fast-forwarded, worktrees pruned/);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(binDir, { recursive: true, force: true });
  }
});

// The verdict shape (skills/merge-review/SKILL.md § Verdict): the heading names the full head, the last line is the verdict.
import { reviewVerdict } from "./merge-after-review.mjs";
const V_HEAD = "c7868b2aa1c0ffee00112233445566778899aabb";
const heading = (sha = V_HEAD, round = 1) => `## Review — round ${round} of 2, tier LIGHT, head ${sha}`;
const post = (body, login = "MrJarrad", at = "2026-10-31T15:00:00Z") => ({ body, author: { login }, at });
const read = (...items) => reviewVerdict(items, V_HEAD, ["MrJarrad"]);

test("the verdict a review subagent writes counts: heading with the full head, findings, last line merge: yes", () => {
  assert.deepEqual(read(post(`${heading()}\n\n**Correctness** — 0 red.\n**Standards** — 1 amber: a name.\n\nmerge: yes`)), { verdict: "yes", sha: V_HEAD });
  assert.deepEqual(read(post(`${heading()}\n\n1 red: the gate leaks.\n\nmerge: no\n`)), { verdict: "no", sha: V_HEAD });
});

test("D-16: a reviewer: line is body text; a subagent reviewer with no session id still counts", () => {
  assert.equal(read(post(`${heading()}\nreviewer: independent subagent (fable)\n\n0 red.\n\nmerge: yes`))?.verdict, "yes");
});

test("D-16: only the full 40-hex head in the heading names the reviewed commit", () => {
  assert.equal(read(post(`${heading(V_HEAD.slice(0, 7))}\n\nmerge: yes`)), null, "a 7-character sha is not a head");
  assert.equal(read(post(`${heading("d".repeat(40))}\n\nmerge: yes`)), null, "another head");
  assert.equal(read(post("## Review\n\nmerge: yes")), null, "no head");
  assert.equal(read(post(`**Review — round 1 of 2, tier LIGHT, head ${V_HEAD}**\n\nmerge: yes`)), null, "bold text is not the heading");
});

test("D-16: the verdict is the last line; a quoted line or a code fence is not it", () => {
  assert.equal(read(post(`${heading()}\n\nRound 1 said:\n> merge: no\n\nThat red is fixed.\n\nmerge: yes`))?.verdict, "yes", "a quoted earlier verdict above the last line is a quote");
  assert.notEqual(read(post(`${heading()}\n\nmerge: yes\n\n> merge: no`))?.verdict, "yes", "a quoted last line is no verdict");
  assert.notEqual(read(post(`${heading()}\n\n\`\`\`\nmerge: yes`))?.verdict, "yes", "a last line inside an open code fence");
  assert.notEqual(read(post(`${heading()}\n\n\`\`\`\nmerge: yes\n\`\`\``))?.verdict, "yes", "a fenced verdict");
  assert.equal(read(post(`\`\`\`\n${heading()}\n\`\`\`\n\nmerge: yes`)), null, "a fenced heading is an example, not a review");
});

test("a review on the head whose last line is not literally the verdict is never a yes, and outranks an older yes", () => {
  for (const last of ["merge: yes — 0 red, 2 amber.", "**merge: yes**", "- merge: yes", "merge: yes.", "Merge condition met."]) {
    assert.notEqual(read(post(`${heading()}\n\n${last}`))?.verdict, "yes", last);
  }
  const older = post(`${heading()}\n\nmerge: yes`, "MrJarrad", "2026-10-31T14:00:00Z");
  const later = post(`${heading(V_HEAD, 2)}\n\n1 red.\n\nmerge: no — 1 red`, "MrJarrad", "2026-10-31T16:00:00Z");
  assert.notEqual(read(older, later)?.verdict, "yes");
  assert.notEqual(read(later, older)?.verdict, "yes", "by time, not list order");
});

test("a preamble above the heading is skipped; a verdict line above the heading is not read", () => {
  assert.equal(read(post(`Posting the reviewer's verdict:\n\n${heading()}\n\n0 red.\n\nmerge: yes`))?.verdict, "yes");
  assert.equal(read(post("Reviewed, all good.\n\nmerge: yes")), null, "no heading, no review");
  assert.equal(read(post(`merge: yes\n${heading()}\n\nmerge: no`))?.verdict, "no");
});

test("only trusted logins count, and the latest review on the head wins", () => {
  assert.equal(read(post(`${heading()}\n\nmerge: yes`, "drive-by")), null);
  assert.equal(read(post(`${heading()}\n\nmerge: yes`, "mrjarrad"))?.verdict, "yes", "logins compare case-insensitively");
  const no = post(`${heading()}\n\nmerge: no`, "MrJarrad", "2026-10-31T14:00:00Z");
  const yes = post(`${heading(V_HEAD, 2)}\n\nmerge: yes`, "MrJarrad", "2026-10-31T16:00:00Z");
  assert.equal(read(no, yes)?.verdict, "yes");
  assert.equal(read(yes, no)?.verdict, "yes");
  assert.equal(read(yes, { ...no, at: "2026-10-31T17:00:00Z" })?.verdict, "no");
});

test("DISC-289: a vault PR carrying a queue/mac job is not notes-only, so the wrap merge needs a reviewer verdict", () => {
  assert.equal(notesOnly(["coordinator/cockpit.md"]), true);
  assert.equal(notesOnly(["coordinator/cockpit.md", "queue/mac/review/20261110T185600Z-pf1507-glide-webkit.md"]), false);
  assert.equal(notesOnly(["queue/mac/pending/j.md"]), false);
});

// --- repos stay clean: the merge refuses what does not belong, and retires the merged work's branches ---

/* A side branch `work` in the scratch remote carrying `files`; returns its head sha. */
function pushWork(remoteDir, files) {
  const d = mkdtempSync(join(tmpdir(), "merge-after-review-work-"));
  execFileSync("git", ["clone", "-q", remoteDir, d]);
  const git = (...a) => execFileSync("git", ["-C", d, "-c", "user.name=test", "-c", "user.email=test@example.com", ...a], { encoding: "utf8" });
  git("checkout", "-q", "-b", "work");
  for (const [path, body] of Object.entries(files)) { mkdirSync(dirname(join(d, path)), { recursive: true }); writeFileSync(join(d, path), body); }
  git("add", "-A"); git("commit", "-q", "-m", "work"); git("push", "-q", "origin", "work");
  const head = git("rev-parse", "HEAD").trim();
  rmSync(d, { recursive: true, force: true });
  return head;
}

test("a reviewed, green change that adds evidence to the repo is refused and never merges", () => {
  const { remoteDir, cloneDir } = makeBareRemoteAndClone("unclean");
  const head = pushWork(remoteDir, { "evidence/shot.png": "x", "src/a.ts": "export const a = 1;\n" });
  const binDir = mkdtempSync(join(tmpdir(), "merge-after-review-bin-"));
  makeFakeGhBin(binDir, JSON.stringify({ statusCheckRollup: [{ conclusion: "SUCCESS" }], mergeable: "MERGEABLE", ...reviewed(head) }));
  try {
    const r = spawnSync("node", [scriptPath, "--pr", "owner/repo#9", "--repo", cloneDir], { encoding: "utf8", env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /refused — this change leaves in the repo what does not belong there:\n\s+evidence: evidence\/shot\.png/);
    assert.equal(existsSync(join(binDir, "merge-args")), false, "gh pr merge is never reached");
  } finally {
    rmSync(cloneDir, { recursive: true, force: true });
    rmSync(binDir, { recursive: true, force: true });
  }
});

test("after the merge, a preview branch carrying the merged pull request's commits is retired", () => {
  const { cloneDir, head } = makeBareRemoteAndClone("retire");
  const binDir = mkdtempSync(join(tmpdir(), "merge-after-review-bin-"));
  makeFakeGhBin(binDir, JSON.stringify({ statusCheckRollup: [{ conclusion: "SUCCESS" }], mergeable: "MERGEABLE", ...reviewed(head) }));
  // The same stub, answering the REST reads branch-retire makes and recording its delete.
  const pull = JSON.stringify({ number: 9, state: "closed", merged_at: "2026-12-03", head: { ref: "claude/nav", sha: head } });
  const view = readFileSync(join(binDir, "gh"), "utf8");
  writeFileSync(join(binDir, "gh"), `#!/usr/bin/env bash
if [ "$1" = api ]; then
  case "$*" in
    *"-X DELETE"*) echo "$*" >> "$(dirname "$0")/deleted"; exit 0 ;;
    *contents/.repo-clean.json*) echo "HTTP 404: Not Found" >&2; exit 1 ;;
    *"page=2"*) echo '[]' ;;
    *repos/owner/repo/branches*) echo '[{"name":"main","commit":{"sha":"m"}},{"name":"preview/nav-1","commit":{"sha":"${head}"}}]' ;;
    *repos/owner/repo/pulls/9/commits*) echo '[{"sha":"${head}"}]' ;;
    *repos/owner/repo/pulls/9*) echo '${pull}' ;;
    *repos/owner/repo/commits/${head}/pulls*) echo '[${pull}]' ;;
    *repos/owner/repo) echo '{"default_branch":"main"}' ;;
    *) echo "no route $*" >&2; exit 1 ;;
  esac
  exit 0
fi
${view.split("\n").slice(1).join("\n")}`);
  try {
    const out = execFileSync("node", [scriptPath, "--pr", "owner/repo#9", "--repo", cloneDir], { encoding: "utf8", env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` } });
    assert.match(out, /merged owner\/repo#9/);
    assert.match(out, /retired 1 branch\(es\): preview\/nav-1/);
    assert.match(readFileSync(join(binDir, "deleted"), "utf8"), /-X DELETE repos\/owner\/repo\/git\/refs\/heads\/preview\/nav-1/);
  } finally {
    rmSync(cloneDir, { recursive: true, force: true });
    rmSync(binDir, { recursive: true, force: true });
  }
});

test("a verdict with no timestamp ranks oldest, whatever order GitHub lists the posts in", () => {
  const yes = `${heading()}\n\n0 red.\n\nmerge: yes`, no = `${heading()}\n\n1 red.\n\nmerge: no`;
  const items = [post(no, "MrJarrad", "2026-10-18T17:00:00Z"), { ...post(yes), at: undefined }, post(yes, "MrJarrad", "2026-10-18T16:00:00Z")];
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) assert.equal(read(...order.map((i) => items[i]))?.verdict, "no", order.join());
  assert.equal(read(post(yes, "MrJarrad", "2026-10-18T16:00:00Z"), { ...post(no), at: undefined })?.verdict, "yes");
});

// The cloud harness appends its "Generated by Claude Code" footer to every comment and review a thread posts (3 Dec: vault #2212's gate read a
// correct verdict as unreadable). That footer alone is ignored; any other text after the verdict still makes it unreadable.
const FOOTER = "\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_";
test("the harness's own footer after the verdict line does not make a verdict unreadable", () => {
  assert.equal(read(post(`${heading()}\n\n0 red.\n\nmerge: yes${FOOTER}`))?.verdict, "yes");
  assert.equal(read(post(`${heading()}\n\n0 red.\n\nmerge: no${FOOTER}`))?.verdict, "no");
});
test("text other than that footer after the verdict still makes it unreadable", () => {
  assert.equal(read(post(`${heading()}\n\nmerge: yes\n\nthanks`))?.verdict, "unreadable");
  assert.equal(read(post(`${heading()}\n\nmerge: yes\n\n---\n_Generated by someone else_`))?.verdict, "unreadable");
});

// DISC-518: a round past the cap of 2 counts only where Jarrad's approval of that round is on record.
const extra = (round, cap, sha = V_HEAD) => `## Review — round ${round} of ${cap}, tier LIGHT, head ${sha}\n\n0 red.\n\nmerge: yes`;
const approval = (cap, ref = `card cmsg_01ABC`, login = "MrJarrad") => post(`round-approval: ${cap} — ${ref}`, login, "2026-12-14T14:00:00Z");

test("DISC-518: an unapproved round 3 never reads as a yes", () => {
  const r = read(post(extra(3, 3)));
  assert.notEqual(r?.verdict, "yes");
  assert.equal(r?.verdict, "unapproved");
});

test("DISC-518: round 3 of 3 with his approval on record is a yes; typed words count too", () => {
  assert.equal(read(approval(3), post(extra(3, 3)))?.verdict, "yes");
  assert.equal(read(approval(3, 'typed: "yes, one more round"'), post(extra(3, 3)))?.verdict, "yes");
  assert.equal(read(post(extra(3, 3)), approval(3))?.verdict, "yes", "by content, not list order");
});

test("DISC-518: the approval must name the same cap, come from a trusted login, and carry a card or his words", () => {
  assert.equal(read(approval(3), post(extra(4, 4)))?.verdict, "unapproved", "round 4 needs its own approval");
  assert.equal(read(approval(4), post(extra(3, 3)))?.verdict, "unapproved", "an approval of another cap");
  assert.equal(read(approval(3, "card cmsg_01ABC", "someone-else"), post(extra(3, 3)))?.verdict, "unapproved", "an untrusted login");
  assert.equal(read(post("round-approval: 3 —"), post(extra(3, 3)))?.verdict, "unapproved", "no reference");
  assert.equal(read(post("> round-approval: 3 — card cmsg_01ABC"), post(extra(3, 3)))?.verdict, "unapproved", "a quoted line");
});

test("DISC-518: the round must fit its cap and the plain two-round shape is unchanged", () => {
  assert.equal(read(approval(3), post(extra(4, 3))), null, "round 4 of 3 is no heading");
  assert.equal(read(post(extra(1, 1))), null, "a cap below 2 is no heading");
  assert.equal(read(post(extra(2, 2)))?.verdict, "yes");
  assert.equal(read(post(extra(3, 2))), null, "round 3 of 2 stays refused");
});

test("DISC-518: a review cannot carry its own approval, and the refusal line says why", async () => {
  const self = post(`round-approval: 3 — card cmsg_01ABC\n${extra(3, 3)}`);
  assert.equal(read(self)?.verdict, "unapproved");
  const { verdictSays } = await import("./merge-after-review.mjs");
  assert.match(verdictSays({ verdict: "unapproved" }), /approval of it is not on record/);
});
