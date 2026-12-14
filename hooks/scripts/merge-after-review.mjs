#!/usr/bin/env node
/* merge-after-review — replaces the parent's manual merge chain and the
   lesson-14 helper (`scripts-not-agents`, 2026-09-22). Refuses to touch
   anything unless the named PR records a passing gate-run tail on its head
   sha (or, with no tail, every `statusCheckRollup` check is SUCCESS) and
   `mergeable` is true; otherwise squash-merges, deletes the branch,
   fast-forwards the repo's own main, and prunes worktrees. `--then-build`
   chains `release-build.mjs --repo <repo>` after a successful merge.

   Pure logic exported: `canMerge()` — the refusal gate, given a PR status
   object shaped like `gh pr view --json statusCheckRollup,mergeable`'s
   output; never merges on a caller's say-so alone.

   Usage:
     node merge-after-review.mjs --pr <owner/repo#n> --repo <path>
       [--dry-run] [--then-build]
   Exit 0 merged (and, with --then-build, built) · 1 refused or any step
   failed, naming which.                                                   */
import { execFileSync } from "node:child_process";
import { check } from "./repo-clean-check.mjs";
import { retire } from "./branch-retire.mjs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mainWorktreeOf, normalizeRepoRoot } from "./repo-layout.mjs";

export function parseArgs(argv) {
  const out = { dryRun: false, thenBuild: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") out.dryRun = true;
    else if (a === "--then-build") out.thenBuild = true;
    else if (a === "--pr") out.pr = argv[++i];
    else if (a === "--repo") out.repo = argv[++i];
  }
  if (out.repo) out.repo = normalizeRepoRoot(out.repo);
  return out;
}

/* Gate-run tail (ruling `no-paid-github`, 2026-10-08): the full suite runs in
   a cloud gate-run lane and its tail is posted on the PR as a comment whose
   first line is `<!-- gate-run-tail -->`, then
   `gate-run: PASS|FAIL sha=<40-hex head sha> exit=<n> cmd=<suite command>`,
   then the tail in a code fence. A tail counts only when its author is in
   `trusted` (the PR's repo owner and the authenticated `gh` user; empty list,
   no tail), its sha equals the PR head, and `exit=` is digits then whitespace
   or end of line. The latest matching comment wins; PASS with exit!=0 or a
   `# fail [1-9]` line in the fence reads as FAIL. Returns `{ verdict, sha }`
   or null. */
export const GATE_RUN_MARKER = "<!-- gate-run-tail -->";
/* The one tail shape every merge script parses (`doer-rules.md` § Gate-run tail); named in each no-tail refusal. */
export const GATE_RUN_FORMAT = `post one PR comment: first line ${GATE_RUN_MARKER}, then \`gate-run: PASS|FAIL sha=<40-hex head sha> exit=<n> cmd=<suite command>\`, then the output tail in a code fence`;
export function gateRunTail(comments, headSha, trusted = []) {
  let found = null;
  for (const c of comments || []) {
    const body = String(c.body || "");
    if (!body.startsWith(GATE_RUN_MARKER) || !trusted.includes(c.author?.login)) continue;
    const m = body.match(/^gate-run: (PASS|FAIL) sha=([0-9a-f]{40}) exit=(\d+)(?=\s|$)/m);
    if (!m || m[2] !== headSha) continue;
    const green = m[1] === "PASS" && m[3] === "0" && !/# fail [1-9]/.test(body);
    found = { verdict: green ? "PASS" : "FAIL", sha: m[2] };
  }
  return found;
}

/* Reviewer verdict (`2026-10-09-every-merge-reviewed`; #361 merged without one). The shape is defined once, in
   `skills/merge-review/SKILL.md` § Verdict, and read here by two fixed lines, never by wording:
   - the heading: the first line outside a code fence that is exactly
     `## Review — round N of 2, tier X, head <40-hex sha>` (a posting thread's preamble may sit above it);
   - the verdict: the last non-blank line of the post, exactly `merge: yes` or `merge: no`.
   A quoted line (`> merge: no`), a line in a code fence, a short sha, a bold or decorated verdict are none of those.
   A review subagent has no session id and writes no `reviewer:` line; any such line is body text.
   `items` are `{ body, author: { login }, at? }`; only `trusted` logins count; the latest review on `headSha` wins,
   by `at` when given (comments and reviews interleave). Returns `{ verdict, sha }` or null, where verdict is "yes",
   "no", or "unreadable" for a review on the head whose last line is not the verdict line: that one fails closed,
   so a later malformed review is never passed over in favour of an older yes. */
export const VERDICT_SHAPE = "first line `## Review — round N of 2, tier X, head <the full 40-hex head sha>`, last line exactly `merge: yes` or `merge: no`; a round past 2 reads `round N of M` (M = N, 3 or more) and counts only with his approval posted by a trusted login as the first line of its own post `round-approval: M — card <card id>` or `round-approval: M — typed: \"<his words>\"` (DISC-518)";
const REVIEW_HEADING = /^## Review — round (\d+) of (\d+), tier [A-Za-z][A-Za-z-]*, head ([0-9a-f]{40})$/;
const ROUND_APPROVAL = /^round-approval: (\d+) — (?:card \S+|typed: ".+")$/;
/* The heading's round fits its cap: cap 2 (the default) or an extra-round cap of 3 or more that the round reaches exactly. */
const roundFits = (round, cap) => cap >= 2 && round >= 1 && round <= cap && (cap === 2 || round === cap);
export function reviewVerdict(items, headSha, trusted = []) {
  const ok = trusted.map((t) => String(t).toLowerCase());
  const head = String(headSha).toLowerCase();
  const timed = (items || []).map((c, i) => ({ c, i, t: Date.parse(c.at) }));
  /* A post with no readable timestamp ranks oldest (then list order), so the sort stays transitive
     and an untimed yes never outranks a timed no (#108 N7). */
  const rank = (x) => (Number.isNaN(x.t) ? -Infinity : x.t);
  timed.sort((x, y) => (rank(x) === rank(y) ? x.i - y.i : rank(x) < rank(y) ? -1 : 1));
  /* A round past the cap of 2 counts only where his approval of that cap is on record: a trusted login's post whose first
     line is `round-approval: M — card <id>` or `— typed: "<words>"`. Without it the review reads "unapproved" and fails closed. */
  const approved = new Set();
  for (const { c } of timed) {
    if (!ok.includes(String(c.author?.login || "").toLowerCase())) continue;
    const a = ROUND_APPROVAL.exec(String(c.body || "").split("\n")[0].trimEnd());
    if (a && !readVerdict(c.body)) approved.add(Number(a[1])); // a review never carries its own approval
  }
  let found = null;
  for (const { c } of timed) {
    if (!ok.includes(String(c.author?.login || "").toLowerCase())) continue;
    const v = readVerdict(c.body);
    if (!v || v.sha !== head) continue;
    const { cap, ...rest } = v;
    found = cap > 2 && !approved.has(cap) ? { ...rest, verdict: "unapproved" } : rest;
  }
  return found;
}

/* One post read as a review: `{ verdict, sha }` when its first heading outside a code fence is the review heading, else null.
   verdict is "yes", "no" or "unreadable" (the last line is not the verdict line). Shared by the merge gate and the routing
   log (routing-facts.mjs counts the merge: no rounds on a thread's PRs), so both read a verdict the same way. */
export function readVerdict(raw) {
  /* The cloud harness appends the "Generated by Claude Code" footer after every comment and review it posts, so a verdict
     posted from a cloud thread can never be the literal last line. That one footer, and only it, is ignored. */
  const body = String(raw || "").replace(/\n+---\n_Generated by \[Claude Code\]\(https:\/\/claude\.ai\/code\)_\s*$/, "");
  const lines = body.split("\n").map((l) => l.trimEnd());
  let fenced = false, at = -1, last = -1, lastFenced = false, h;
  lines.forEach((l, n) => {
    const fence = /^\s*(?:```|~~~)/.test(l);
    if (fence) fenced = !fenced;
    if (at < 0 && !fenced && !fence && (h = REVIEW_HEADING.exec(l)) && roundFits(Number(h[1]), Number(h[2]))) at = n;
    if (l.trim()) { last = n; lastFenced = fenced || fence; }
  });
  if (at < 0) return null;
  const m = last > at && !lastFenced ? /^merge: (yes|no)$/.exec(lines[last]) : null;
  const [, , cap, sha] = REVIEW_HEADING.exec(lines[at]);
  return { verdict: m ? m[1] : "unreadable", sha, ...(Number(cap) > 2 ? { cap: Number(cap) } : {}) };
}

/* What the latest review on the head says when it is not a yes, for a refusal line. */
export const verdictSays = (review) => (!review || review.verdict === "yes" ? "" : review.verdict === "no" ? " (the latest review on it says merge: no)" : review.verdict === "unapproved" ? " (that review is a round past 2 and his approval of it is not on record)" : " (the latest review on it does not end with the verdict line)");

/* Records-only vault PR (`2026-11-29-vault-prs-reviewed-when-agents-follow-the-text`, which narrows
   `2026-10-18-coordinator-merges-own-vault-notes`): every changed path is a markdown record and none is text agents
   follow (matched case-insensitively): CLAUDE.md, CONTEXT.md, `fleet/rulings/`, a project brief at any depth under `projects/`, `coordinator/` CONTRACT, status-doc, neutral-briefs-never-steer or intake-discipline, `scripts/`, `hooks/`,
   `.github/` and `.claude/` (CI, settings), or `queue/mac/` (DISC-289: a Mac job is markdown the runner executes once the
   PR merges). Those need a reviewer's `merge: yes` on the pinned head. The name stays `notesOnly`. */
const AGENT_FOLLOWED = /(^|\/)(CLAUDE|CONTEXT)\.md$|^fleet\/rulings\/|^projects\/(.+\/)?[^/]*-brief\.md$|^coordinator\/(CONTRACT|status-doc|neutral-briefs-never-steer|intake-discipline)\.md$|^(scripts|hooks)\/|^\.(github|claude)\//i;
export function notesOnly(paths) {
  return paths.length > 0 && paths.every((p) => /\.md$/i.test(p) && !AGENT_FOLLOWED.test(p) && !/^queue\/mac\//.test(p));
}

/* Logins whose gate-run tail counts: the repo owner and the authenticated
   `gh` user (a failed `gh api user` leaves the owner alone). */
export function trustedLogins(ownerRepo, runGh) {
  const out = [String(ownerRepo).split("/")[0]];
  try {
    out.push(runGh(["api", "user", "--jq", ".login"]).trim());
  } catch {}
  return out;
}

/* `status` is `{ statusCheckRollup, mergeable, headRefOid, comments, trusted }`
   (the first four are `gh pr view --json statusCheckRollup,mergeable,headRefOid,comments`;
   `trusted` comes from `trustedLogins`).
   Returns `{ ok: true }` or `{ ok: false, reason }`. A gate-run tail on the head
   sha decides the suite: PASS makes a missing or failed GitHub check non-blocking,
   FAIL refuses. With no tail for the head sha, the rollup rule stands (every
   check SUCCESS; an empty rollup is refused). `mergeable` must always be
   MERGEABLE. */
export function canMerge(status) {
  const tail = gateRunTail(status.comments, status.headRefOid, status.trusted);
  if (tail?.verdict === "FAIL") {
    return { ok: false, reason: "gate-run tail on the head sha is FAIL" };
  }
  if (!tail) {
    const rollup = status.statusCheckRollup || [];
    if (rollup.length === 0) {
      return { ok: false, reason: `no gate-run tail on the head sha and no status checks — nothing to prove green against; run the gate-run lane and ${GATE_RUN_FORMAT}` };
    }
    const notSuccess = rollup.filter((c) => c.conclusion !== "SUCCESS");
    if (notSuccess.length > 0) {
      return {
        ok: false,
        reason: `no gate-run tail on the head sha and ${notSuccess.length} check(s) not SUCCESS: ${notSuccess.map((c) => c.conclusion).join(", ")}; to prove the suite instead, ${GATE_RUN_FORMAT}`,
      };
    }
  }
  if (status.mergeable !== "MERGEABLE") {
    return { ok: false, reason: `mergeable=${status.mergeable}, not MERGEABLE` };
  }
  return { ok: true };
}

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: "utf8", ...opts });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.pr || !args.repo) {
    console.error("Usage: node merge-after-review.mjs --pr <owner/repo#n> --repo <path> [--dry-run] [--then-build]");
    process.exit(1);
  }
  const [ownerRepo, prNumber] = String(args.pr).split("#");

  let status;
  try {
    const out = run("gh", ["pr", "view", prNumber, "--repo", ownerRepo, "--json", "statusCheckRollup,mergeable,headRefOid,comments,reviews,files"]);
    status = JSON.parse(out);
    status.trusted = trustedLogins(ownerRepo, (a) => run("gh", a));
  } catch (err) {
    console.error(`merge-after-review: did not read PR status — ${err.message}`);
    process.exit(1);
  }

  const verdict = canMerge(status);
  if (!verdict.ok) {
    console.error(`merge-after-review: refused — ${verdict.reason}`);
    process.exit(1);
  }
  // Records-only vault PRs merge themselves; any other vault PR needs a verdict (`2026-11-29-vault-prs-reviewed-when-agents-follow-the-text`).
  const at = (k) => (c) => ({ ...c, at: c[k] });
  const review = reviewVerdict([...(status.comments || []).map(at("createdAt")), ...(status.reviews || []).map(at("submittedAt"))], status.headRefOid, status.trusted);
  const notes = /^mrjarrad\/jhd-vault$/i.test(ownerRepo) && notesOnly((status.files || []).map((f) => f.path));
  if (!notes && review?.verdict !== "yes") {
    console.error(`merge-after-review: refused — no reviewer verdict with merge: yes on head ${String(status.headRefOid).slice(0, 7)}${verdictSays(review)}; dispatch the reviewer first (verdict shape: ${VERDICT_SHAPE})`);
    process.exit(1);
  }
  // Repos stay clean: the whole check, on the clone, at the head that would merge.
  try {
    const at = mainWorktreeOf(args.repo);
    run("git", ["-C", at, "fetch", "-q", "origin", status.headRefOid, "+main:refs/remotes/origin/main"], { stdio: ["ignore", "pipe", "pipe"] });
    const clean = check({ repo: at, head: status.headRefOid, baseRef: "origin/main" });
    if (!clean.ok) {
      console.error(`merge-after-review: refused — this change leaves in the repo what does not belong there:\n${clean.findings.map((f) => `  ${f.rule}: ${f.path} — ${f.why}`).join("\n")}`);
      process.exit(1);
    }
  } catch (err) {
    console.error(`merge-after-review: refused — repo-clean-check did not run (${err.message})`);
    process.exit(1);
  }
  if (args.dryRun) {
    console.log(`merge-after-review --dry-run: would squash-merge ${args.pr}, delete branch, ff main, prune worktrees`);
    if (args.thenBuild) console.log(`  would then run release-build.mjs --repo ${args.repo}`);
    process.exit(0);
  }

  // Always the `main` worktree for a bare-layout repo, the repo root for a
  // plain checkout — never a `checkout` inside `main`, whose own branch
  // never moves off `main` (`2026-09-22-scripts-not-agents` § Layout); only
  // a fast-forward pull.
  const gitDir = mainWorktreeOf(args.repo);
  try {
    run("gh", ["pr", "merge", prNumber, "--repo", ownerRepo, "--squash", "--delete-branch", "--match-head-commit", status.headRefOid]);
    run("git", ["-C", gitDir, "pull", "--ff-only"]);
    run("git", ["-C", gitDir, "worktree", "prune"]);
  } catch (err) {
    console.error(`merge-after-review: did not complete the merge — ${err.message}`);
    process.exit(1);
  }
  console.log(`merged ${args.pr}, main fast-forwarded, worktrees pruned`);
  // The merged work's other branches (its preview rounds) retire with it; a failure here never unmerges anything.
  try {
    const gone = await retire({ repo: ownerRepo, pr: Number(prNumber), apply: true, gh: (a) => run("gh", a, { stdio: ["ignore", "pipe", "pipe"] }) });
    if (gone.deleted.length) console.log(`retired ${gone.deleted.length} branch(es): ${gone.deleted.join(", ")}`);
    if (gone.refused.length) console.log(`could not retire: ${gone.refused.map((b) => b.name).join(", ")}; run branch-retire.mjs --repo ${ownerRepo} --pr ${prNumber} --apply`);
  } catch (err) {
    console.log(`branch-retire did not run (${String(err.message).split("\n")[0]}); run branch-retire.mjs --repo ${ownerRepo} --pr ${prNumber} --apply`);
  }

  if (args.thenBuild) {
    const releaseBuildPath = join(new URL(".", import.meta.url).pathname, "release-build.mjs");
    try {
      const out = run("node", [releaseBuildPath, "--repo", args.repo]);
      console.log(out);
    } catch (err) {
      console.error(`merge-after-review: merge succeeded but --then-build failed — ${err.message}`);
      process.exit(1);
    }
  }
  process.exit(0);
}

if (process.argv[1] && process.argv[1].endsWith("merge-after-review.mjs")) await main();
