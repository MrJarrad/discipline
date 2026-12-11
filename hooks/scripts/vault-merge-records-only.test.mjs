// 1.148.0: ruling 2026-10-18-live-walk-before-look-links (DISC-190) and lesson
// 2026-10-18-helper-waits-for-go (both parts, incl. the #361 addendum: a product-repo merge
// without a reviewer verdict is refused by a hook). Run: node --test hooks/scripts/vault-merge-records-only.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
// Loaded dynamically so a pre-1.148.0 tree reports each check red, not one load error (#108 N4).
const mar = await import("./merge-after-review.mjs");
const missing = (n) => () => { throw new Error(`${n} is not exported`); };
const reviewVerdict = mar.reviewVerdict ?? missing("reviewVerdict");
const notesOnly = mar.notesOnly ?? missing("notesOnly");

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const HEAD = "c137007fc1159f87d0fc58e885fc8b71b0362275";
const OLD = "99835ca0000000000000000000000000000000aa";
const c = (body, login = "MrJarrad", at) => ({ body, author: { login }, at });
// Real verdict openings posted 2026-10-18 (heading + verdict line, verbatim).
const REAL = {
  d107r2: (s) => `## Reviewer verdict: round 2 of 2 (LIGHT), head ${s}\n\n**merge: no.** All four round-1 findings are closed.`,
  d107r3: (s) => `## Review round 3 (routine, LIGHT): round-2 red only, head \`${s}\`\n\n**Verdict: the round-2 red is closed. No regressions found. merge: yes.**`,
  pf339: (s) => `## Review — G35 prune + round-2 RED-1 residue — head ${s} (tier FULL)\n\n**merge: yes.** No red finding is open.`,
  pf362: (s) => `## Release review — round 1 — head ${s} (tier LIGHT)\n\n**merge: yes.** This release carries two PRs, and only those two.`,
  d108r1: (s) => `## Review — round 1 of 2, tier FULL — head ${s}\n\n**merge: no.** Two red findings.`,
};
const S7 = HEAD.slice(0, 7);


test("(B2) a verdict on an older head, an untrusted author, or a progress comment does not count", () => {
  assert.equal(reviewVerdict([c(REAL.pf339(OLD.slice(0, 7)))], HEAD, ["MrJarrad"]), null);
  assert.equal(reviewVerdict([c(REAL.pf339(S7), "rando")], HEAD, ["MrJarrad"]), null);
  assert.equal(reviewVerdict([c(`Round 1 is fixed in ${S7}. merge: yes`)], HEAD, ["MrJarrad"]), null);
});



test("(B2) records-only means markdown records outside the text agents follow; anything else needs a reviewer", () => {
  assert.equal(notesOnly(["projects/portfolio/portfolio-queue.md", "projects/portfolio/handovers/h.md", "references/r.md", "fleet/rulings-evidence/x.md"]), true);
  assert.equal(notesOnly(["projects/x.md", "scripts/cloud-start.sh"]), false);
  assert.equal(notesOnly([".github/workflows/notes.md"]), false);
  assert.equal(notesOnly([]), false);
});

test("2026-11-29: cockpit and state records stay records-only", () => {
  for (const p of ["coordinator/cockpit.md", "projects/p/p-status.md", "projects/p/decisions/d.md", "projects/p/briefs-notes.md"]) assert.equal(notesOnly([p]), true, p);
});

test("2026-11-29: a vault PR touching text agents follow is not records-only", () => {
  for (const p of ["CLAUDE.md", "fleet/rulings/x.md", "projects/portfolio/portfolio-brief.md", "coordinator/CONTRACT.md", "coordinator/status-doc.md", ".claude/x.md", "scripts/README.md", "hooks/notes.md", "coordinator/neutral-briefs-never-steer.md", "coordinator/intake-discipline.md", "CONTEXT.md", "projects/portfolio/decisions/sub/x-brief.md", "claude.md", "Fleet/Rulings/x.md", "projects/p/P-Brief.md"]) {
    assert.equal(notesOnly(["projects/portfolio/portfolio-queue.md", p]), false, p);
  }
});

/* Hook seam: PreToolUse on mcp__github__merge_pull_request, reading the session transcript for the
   PR's fetched comments and reviews (cloud parents merge through the GitHub MCP, not merge-after-review.mjs). */
const gate = join(root, "hooks/bin/merge-review-gate.mjs");
const dir = () => mkdtempSync(join(tmpdir(), "s32-"));
/* calls: [{ name, input, items | text }] → a transcript in the real Claude Code JSONL shape. */
// DISC-395: a vault merge also needs a clean list-drift-check stamp on the pinned head, so every fixture transcript carries one.
const GREEN = [
  { type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "green-checks", name: "Bash", input: { command: `node ${join(root, "hooks/scripts/list-drift-check.mjs")} --vault /v/pr --new-vs /v/main` } }] } },
  { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "green-checks", content: [{ type: "text", text: JSON.stringify({ listDriftCheck: { head: "c137007fc1159f87d0fc58e885fc8b71b0362275", base: "b".repeat(40), added: 0, clean: true, origin: "https://github.com/MrJarrad/jhd-vault" } }) }] }] } },
];
const transcript = (calls, d = dir()) => {
  const p = join(d, "t.jsonl");
  const lines = calls.flatMap((k, i) => {
    const id = `toolu_${i}`;
    const text = k.text ?? JSON.stringify(k.items);
    return [
      { type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name: k.name ?? "mcp__github__pull_request_read", input: k.input }] } },
      { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }] } },
    ];
  });
  writeFileSync(p, [...lines, ...GREEN].map((l) => JSON.stringify(l)).join("\n") + "\n");
  return p;
};
const comments = (pull, bodies, repo = "jhd-portfolio") => ({ input: { method: "get_comments", owner: "MrJarrad", repo, pullNumber: pull }, items: bodies.map((body) => ({ body, user: { login: "MrJarrad" } })) });
const runGate = (tool_input, transcript_path, raw) => {
  const out = execFileSync(process.execPath, [gate], { input: raw ?? JSON.stringify({ tool_name: "mcp__github__merge_pull_request", tool_input, transcript_path }), encoding: "utf8" });
  return out.trim() ? JSON.parse(out).hookSpecificOutput : { permissionDecision: "allow" };
};
const pr = (extra = {}) => ({ owner: "MrJarrad", repo: "jhd-portfolio", pullNumber: 361, expectedHeadSha: HEAD, ...extra });





test("(B2) comments fetched for another PR do not count", () => {
  assert.equal(runGate(pr(), transcript([comments(360, [REAL.d107r3(S7)])])).permissionDecision, "deny");
});



test("(B2) the gate fails closed: unreadable input or a crash refuses the merge with a clear message", () => {
  const d = runGate(null, null, "not json");
  assert.equal(d.permissionDecision, "deny");
  assert.match(d.permissionDecisionReason, /fail(s|ed)? closed/);
});

