// DISC-367 slice 2: the portfolio merge needs its feature cards in the same PR, or denies naming the CLI.
// Run: node --test hooks/bin/card-gate-merge.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { mergeForms, NOT_MERGES, UNREADABLE_MERGES } from "../scripts/lib/fixtures/merge-command-forms.mjs";

const hook = join(dirname(fileURLToPath(import.meta.url)), "card-gate-merge.mjs");
const HEAD = "a".repeat(40);
const run = (repo, cwd, env = {}, head = HEAD) => {
  const out = execFileSync(process.execPath, [hook], {
    input: JSON.stringify({ tool_name: "mcp__github__merge_pull_request", cwd, tool_input: { owner: "MrJarrad", repo, pullNumber: 711, expectedHeadSha: head } }),
    encoding: "utf8", env: { PATH: process.env.PATH, HOME: mkdtempSync(join(tmpdir(), "h-")), ...env },
  });
  return (out.trim() && JSON.parse(out).hookSpecificOutput) || { permissionDecision: "allow" };
};

test("a vault merge is none of this gate's business; another repo with no clone passes", () => {
  assert.equal(run("jhd-vault", tmpdir()).permissionDecision, "allow");
  assert.equal(run("discipline", tmpdir(), { CARD_GATE_ROOT: join(tmpdir(), "nowhere") }).permissionDecision, "allow");
});

test("a portfolio merge with no clone to read denies and names the CLI to run", () => {
  const r = run("jhd-portfolio", tmpdir(), { JHD_PORTFOLIO_ROOT: join(tmpdir(), "nowhere") });
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /card-gate\.mjs --repo <portfolio clone> --pr 711/);
});

test("a portfolio merge whose PR files cannot be fetched fails closed, with the reason", () => {
  const clone = mkdtempSync(join(tmpdir(), "clone-"));
  execFileSync("git", ["init", "-q", clone]);
  const r = run("jhd-portfolio", tmpdir(), { JHD_PORTFOLIO_ROOT: clone });
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /unreadable|fetch/);
});

test("a deny prints the resolved clone path in the command it asks you to run", () => {
  const clone = mkdtempSync(join(tmpdir(), "clone-"));
  execFileSync("git", ["init", "-q", clone]);
  const r = run("jhd-portfolio", tmpdir(), { JHD_PORTFOLIO_ROOT: clone });
  assert.ok(r.permissionDecisionReason.includes(`--repo ${clone} --pr 711`), r.permissionDecisionReason);
});

// A real PR ref: origin carries refs/pull/711/{head,merge}; the clone fetches them as the hook does.
const git = (d, ...a) => execFileSync("git", ["-C", d, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
const prClone = ({ inventory, card }) => {
  const o = mkdtempSync(join(tmpdir(), "origin-"));
  git(o, "init", "-q", "-b", "main");
  mkdirSync(join(o, "src/components"), { recursive: true });
  writeFileSync(join(o, "src/components/hoverboard.tsx"), "a\n");
  if (inventory) { mkdirSync(join(o, "docs/site/cards"), { recursive: true }); writeFileSync(join(o, "docs/site/inventory.md"), "### `hoverboard` (1)\n\n| Module | n |\n| - | - |\n| `components/hoverboard.tsx` | 1 |\n"); }
  git(o, "add", "-A"); git(o, "commit", "-qm", "base");
  git(o, "checkout", "-qb", "pr");
  writeFileSync(join(o, "src/components/hoverboard.tsx"), "b\n");
  if (card) writeFileSync(join(o, "docs/site/cards/hoverboard.md"), "card\n");
  git(o, "add", "-A"); git(o, "commit", "-qm", "change");
  const head = git(o, "rev-parse", "HEAD");
  git(o, "checkout", "-q", "main"); git(o, "merge", "-q", "--no-ff", "-m", "merge", "pr");
  git(o, "update-ref", "refs/pull/711/head", head); git(o, "update-ref", "refs/pull/711/merge", "HEAD");
  const c = mkdtempSync(join(tmpdir(), "clone-"));
  execFileSync("git", ["clone", "-q", o, c]);
  return { c, head };
};

test("a PR changing a mapped module with its card passes", () => {
  const { c, head } = prClone({ inventory: true, card: true });
  assert.equal(run("jhd-portfolio", tmpdir(), { JHD_PORTFOLIO_ROOT: c }, head).permissionDecision, "allow");
});

test("the same PR without the card is denied, naming the card and the clone path", () => {
  const { c, head } = prClone({ inventory: true, card: false });
  const r = run("jhd-portfolio", tmpdir(), { JHD_PORTFOLIO_ROOT: c }, head);
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /docs\/site\/cards\/hoverboard\.md/);
});

test("a head with no inventory.md passes with a printed notice, never a lock-out", () => {
  const { c, head } = prClone({ inventory: false, card: false });
  const out = execFileSync(process.execPath, [hook], {
    input: JSON.stringify({ tool_name: "mcp__github__merge_pull_request", cwd: tmpdir(), tool_input: { owner: "MrJarrad", repo: "jhd-portfolio", pullNumber: 711, expectedHeadSha: head } }),
    encoding: "utf8", env: { PATH: process.env.PATH, HOME: tmpdir(), JHD_PORTFOLIO_ROOT: c },
  });
  assert.match(JSON.parse(out).systemMessage, /card gate inactive: no docs\/features\/inventory\.md or docs\/site\/inventory\.md/);
});

// DISC-431: cloud threads merge with gh, not the GitHub MCP; the same gate reads those Bash commands.
const bash = (command, env = {}, cwd = tmpdir()) => {
  const out = execFileSync(process.execPath, [hook], {
    input: JSON.stringify({ tool_name: "Bash", cwd, tool_input: { command } }),
    encoding: "utf8", env: { PATH: process.env.PATH, HOME: mkdtempSync(join(tmpdir(), "h-")), ...env },
  });
  return (out.trim() && JSON.parse(out).hookSpecificOutput) || { permissionDecision: "allow" };
};

test("a gh api merge of a portfolio PR without its card is denied, like the MCP merge", () => {
  const { c, head } = prClone({ inventory: true, card: false });
  const r = bash(`gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/711/merge -f merge_method=squash -f sha=${head}`, { JHD_PORTFOLIO_ROOT: c });
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /docs\/site\/cards\/hoverboard\.md/);
});

test("a gh api merge with its card passes", () => {
  const { c, head } = prClone({ inventory: true, card: true });
  assert.equal(bash(`gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/711/merge -f sha=${head}`, { JHD_PORTFOLIO_ROOT: c }).permissionDecision, "allow");
});

// D-08: one walker reads the merge, so every shell form a thread can write is held to the PR's cards.
{
  const bare = prClone({ inventory: true, card: false }), carded = prClone({ inventory: true, card: true });
  const forms = (head) => mergeForms({ owner: "MrJarrad", repo: "jhd-portfolio", n: 711, sha: head });
  forms(bare.head).forEach((form, i) => {
    test(`${form.name}: a portfolio merge without its card is denied, with it allowed`, () => {
      const r = bash(form.command, { JHD_PORTFOLIO_ROOT: bare.c });
      assert.equal(r.permissionDecision, "deny");
      assert.match(r.permissionDecisionReason, /docs\/site\/cards\/hoverboard\.md/);
      assert.equal(bash(forms(carded.head)[i].command, { JHD_PORTFOLIO_ROOT: carded.c }).permissionDecision, "allow");
    });
  });
}

for (const [name, command, reason] of UNREADABLE_MERGES) {
  test(`${name}: refused with its reason, never passed as unparsed`, () => {
    const r = bash(command);
    assert.equal(r.permissionDecision, "deny");
    assert.match(r.permissionDecisionReason, reason);
  });
}

test("a command that only mentions a merge is not a merge", () => {
  for (const command of NOT_MERGES) assert.equal(bash(command).permissionDecision, "allow", command);
});

test("two merges in one command: the second PR's cards are checked too", () => {
  const { c, head } = prClone({ inventory: true, card: false });
  const r = bash(`gh api -X PUT repos/MrJarrad/jhd-vault/pulls/9/merge -f sha=${head} && gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/711/merge -f sha=${head}`, { JHD_PORTFOLIO_ROOT: c });
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /hoverboard/);
});

test("other Bash commands and vault gh merges pass untouched", () => {
  assert.equal(bash("ls -la").permissionDecision, "allow");
  assert.equal(bash("gh api -X PUT repos/MrJarrad/jhd-vault/pulls/9/merge").permissionDecision, "allow");
});

test("an unnumbered gh pr merge on a portfolio branch is refused, asking for the number", () => {
  const r = bash("gh pr merge --squash -R MrJarrad/jhd-portfolio");
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /PR number/);
});

// DISC-431: every product repo. A docs/features repo merged through gh is held to its cards too.
const featuresClone = ({ card }) => {
  const o = mkdtempSync(join(tmpdir(), "origin-f-"));
  git(o, "init", "-q", "-b", "main");
  mkdirSync(join(o, "docs/features/cards"), { recursive: true }); mkdirSync(join(o, "plugins/export"), { recursive: true });
  writeFileSync(join(o, "docs/features/inventory.md"), "---\nmodule_root: \"\"\nmodule_dirs: plugins\n---\n\n### `export` (1)\n\n| Module | n |\n| - | - |\n| `plugins/export/main.ts` | 1 |\n");
  writeFileSync(join(o, "docs/features/cards/export.md"), "card\n");
  writeFileSync(join(o, "plugins/export/main.ts"), "a\n");
  git(o, "add", "-A"); git(o, "commit", "-qm", "base");
  git(o, "checkout", "-qb", "pr");
  writeFileSync(join(o, "plugins/export/main.ts"), "b\n");
  if (card) writeFileSync(join(o, "docs/features/cards/export.md"), "card2\n");
  git(o, "add", "-A"); git(o, "commit", "-qm", "change");
  const head = git(o, "rev-parse", "HEAD");
  git(o, "checkout", "-q", "main"); git(o, "merge", "-q", "--no-ff", "-m", "merge", "pr");
  git(o, "update-ref", "refs/pull/5/head", head); git(o, "update-ref", "refs/pull/5/merge", "HEAD");
  const c = mkdtempSync(join(tmpdir(), "clone-f-"));
  execFileSync("git", ["clone", "-q", o, c]);
  return { c, head };
};

test("DISC-431: a figma-plugins gh merge changing a mapped module without its card is denied", () => {
  const { c, head } = featuresClone({ card: false });
  const r = bash(`gh api -X PUT repos/MrJarrad/figma-plugins/pulls/5/merge -f sha=${head}`, { CARD_GATE_ROOT: c });
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /docs\/features\/cards\/export\.md/);
});

test("DISC-431: the same merge with its card passes", () => {
  const { c, head } = featuresClone({ card: true });
  assert.equal(bash(`gh api -X PUT repos/MrJarrad/figma-plugins/pulls/5/merge -f sha=${head}`, { CARD_GATE_ROOT: c }).permissionDecision, "allow");
});

test("DISC-431: a non-portfolio merge with no local clone passes, saying the cards were not checked", () => {
  const out = execFileSync(process.execPath, [hook], {
    input: JSON.stringify({ tool_name: "Bash", cwd: tmpdir(), tool_input: { command: "gh api -X PUT repos/MrJarrad/handoff-css/pulls/3/merge" } }),
    encoding: "utf8", env: { PATH: process.env.PATH, HOME: tmpdir(), CARD_GATE_ROOT: join(tmpdir(), "nowhere") },
  });
  assert.match(JSON.parse(out).systemMessage, /no local handoff-css clone, feature cards not checked/);
});

test("DISC-431: a Bash call with unreadable input never blocks the shell", () => {
  const out = execFileSync(process.execPath, [hook], { input: "{not json", encoding: "utf8", env: { PATH: process.env.PATH, HOME: tmpdir() } });
  assert.equal(out.trim(), "");
});

test("round 1 amber 2: a repo whose main has no docs inventory is skipped before any fetch", () => {
  const c = mkdtempSync(join(tmpdir(), "nodocs-"));
  git(c, "init", "-q", "-b", "main"); writeFileSync(join(c, "a.ts"), "a\n"); git(c, "add", "-A"); git(c, "commit", "-qm", "a");
  git(c, "remote", "add", "origin", "https://github.com/MrJarrad/capture-app.git");
  assert.equal(bash("gh api -X PUT repos/MrJarrad/capture-app/pulls/404/merge", { CARD_GATE_ROOT: c }).permissionDecision, "allow");
});

// DISC-407: a repo whose cards live in the vault merges only with its cards in the paired vault change.
// Fixture: a code origin with PR 9 from branch claude/feat touching hooks/bin/thing.mjs, and a vault origin whose
// dc-inventory maps thing.mjs to dc-card-thing. The paired vault change is a same-named branch or a main commit naming the PR.
const CARD = "projects/jhd-discipline/features/dc-card-thing.md";
const vaultCardFixture = ({ vaultBranch = false, mainCommit = "", exempt = false, otherBranch = false }) => {
  const o = mkdtempSync(join(tmpdir(), "dc-origin-"));
  git(o, "init", "-q", "-b", "main");
  mkdirSync(join(o, "hooks/bin"), { recursive: true });
  writeFileSync(join(o, "hooks/bin/thing.mjs"), "a\n");
  git(o, "add", "-A"); git(o, "commit", "-qm", "base");
  git(o, "checkout", "-qb", otherBranch ? "claude/other" : "claude/feat");
  writeFileSync(join(o, "hooks/bin/thing.mjs"), "b\n");
  git(o, "add", "-A"); git(o, "commit", "-qm", exempt ? "change\n\nCard: no change — a comment only" : "change");
  const head = git(o, "rev-parse", "HEAD");
  git(o, "checkout", "-q", "main"); git(o, "merge", "-q", "--no-ff", "-m", "merge", otherBranch ? "claude/other" : "claude/feat");
  git(o, "update-ref", "refs/pull/9/head", head); git(o, "update-ref", "refs/pull/9/merge", "HEAD");
  const code = mkdtempSync(join(tmpdir(), "dc-clone-"));
  execFileSync("git", ["clone", "-q", o, code]);

  const v = mkdtempSync(join(tmpdir(), "vault-origin-"));
  git(v, "init", "-q", "-b", "main");
  mkdirSync(join(v, "projects/jhd-discipline/features"), { recursive: true });
  writeFileSync(join(v, "projects/jhd-discipline/features/dc-inventory.md"), "## Hooks\n\n| Code | Card |\n| - | - |\n| `thing.mjs` | [[dc-card-thing]] |\n");
  git(v, "add", "-A"); git(v, "commit", "-qm", "vault base");
  if (vaultBranch) {
    git(v, "checkout", "-qb", "claude/feat");
    writeFileSync(join(v, CARD), "card\n"); git(v, "add", "-A"); git(v, "commit", "-qm", "card"); git(v, "checkout", "-q", "main");
  }
  if (mainCommit) { writeFileSync(join(v, CARD), "card\n"); git(v, "add", "-A"); git(v, "commit", "-qm", mainCommit); }
  const vault = mkdtempSync(join(tmpdir(), "vault-clone-"));
  execFileSync("git", ["clone", "-q", v, vault]);
  return { code, vault, head };
};
const mergeDc = (f, extra = {}) => run9(f.code, f.vault, f.head, extra);
const run9 = (code, vault, head, extra = {}) => {
  const out = execFileSync(process.execPath, [hook], {
    input: JSON.stringify({ tool_name: "mcp__github__merge_pull_request", cwd: tmpdir(), tool_input: { owner: "MrJarrad", repo: "discipline", pullNumber: 9, expectedHeadSha: head } }),
    encoding: "utf8", env: { PATH: process.env.PATH, HOME: mkdtempSync(join(tmpdir(), "h-")), CARD_GATE_ROOT: code, ...(vault ? { VAULT_ROOT: vault } : {}), ...extra },
  });
  return { out, r: (out.trim() && JSON.parse(out).hookSpecificOutput) || { permissionDecision: "allow" } };
};

test("vault cards: a discipline PR with no card in the vault is denied, naming the card, both marks and the CLI", () => {
  const { r } = mergeDc(vaultCardFixture({}));
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /dc-card-thing \(changed: hooks\/bin\/thing\.mjs\)/);
  assert.match(r.permissionDecisionReason, /named exactly like this PR's branch/);
  assert.match(r.permissionDecisionReason, /discipline #9/);
});

test("vault cards: a same-named vault branch carrying the card passes", () => {
  assert.equal(mergeDc(vaultCardFixture({ vaultBranch: true })).r.permissionDecision, "allow");
});

test("vault cards: a vault main commit naming the PR (after its branch is gone) passes, in the list form too", () => {
  assert.equal(mergeDc(vaultCardFixture({ mainCommit: "Cards for the hook (discipline #9)" })).r.permissionDecision, "allow");
  assert.equal(mergeDc(vaultCardFixture({ mainCommit: "Cards (discipline #4, #9)" })).r.permissionDecision, "allow");
});

test("vault cards: a main commit naming another PR number does not count (#19 is not #9)", () => {
  assert.equal(mergeDc(vaultCardFixture({ mainCommit: "Cards (discipline #19)" })).r.permissionDecision, "deny");
});

test("vault cards: a vault branch with a different name than the PR's branch does not count", () => {
  assert.equal(mergeDc(vaultCardFixture({ vaultBranch: true, otherBranch: true })).r.permissionDecision, "deny");
});

test("vault cards: the escape commit passes and the reason is printed", () => {
  const { out, r } = mergeDc(vaultCardFixture({ exempt: true }));
  assert.equal(r.permissionDecision, "allow");
  assert.match(JSON.parse(out).systemMessage, /a comment only/);
});

test("vault cards: no vault clone to read denies and names the CLI to run by hand", () => {
  const f = vaultCardFixture({ vaultBranch: true });
  const { r } = run9(f.code, "", f.head, { VAULT_ROOT: join(tmpdir(), "nowhere") });
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /vault-card-check\.mjs change --vault <vault clone> --project dc/);
});
