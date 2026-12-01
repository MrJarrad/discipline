// DISC-367 slice 2: the portfolio merge needs its feature cards in the same PR, or denies naming the CLI.
// Run: node --test hooks/bin/card-gate-merge.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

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

test("mergeTarget reads gh merges and ignores everything else", async () => {
  const { mergeTarget } = await import(hook);
  const b = (command) => mergeTarget({ tool_name: "Bash", cwd: tmpdir(), tool_input: { command } });
  assert.deepEqual(b(`gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/711/merge -f merge_method=squash -f sha=${HEAD}`),
    { owner: "MrJarrad", repo: "jhd-portfolio", pullNumber: 711, expectedHeadSha: HEAD });
  assert.equal(b("gh api --method PUT repos/MrJarrad/jhd-portfolio/pulls/12/ccr/auto_merge -f merge_method=squash").pullNumber, 12);
  assert.equal(b("gh api repos/MrJarrad/jhd-portfolio/pulls/711/merge"), null, "a GET only asks whether it merged");
  assert.equal(b("gh api repos/MrJarrad/jhd-portfolio/pulls/711/files"), null);
  assert.equal(b("git merge --no-edit FETCH_HEAD"), null);
  assert.deepEqual(b("gh pr merge 711 --squash -R MrJarrad/jhd-portfolio"), { owner: "MrJarrad", repo: "jhd-portfolio", pullNumber: 711 });
  assert.deepEqual(mergeTarget({ tool_name: "mcp__github__merge_pull_request", tool_input: { repo: "x" } }), { repo: "x" });
});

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

// Round 1 red and amber 1: a merge is a gh command actually run, not text that mentions one.
test("round 1: text that only mentions a merge is not a merge", async () => {
  const { mergeTarget } = await import(hook);
  const b = (command) => mergeTarget({ tool_name: "Bash", cwd: tmpdir(), tool_input: { command } });
  assert.equal(b('grep -rn "gh pr merge" docs/'), null);
  assert.equal(b("grep -rn 'gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/5/merge' ."), null);
  assert.equal(b("cat > note.md <<'EOF2'\nrun gh pr merge 12 -R MrJarrad/jhd-portfolio\nEOF2\necho done"), null);
  assert.equal(b('echo "gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/5/merge"'), null);
  assert.equal(b("git commit -m 'gh pr merge 5 later'"), null);
});

test("round 1: the ways around the first parser are all read as merges", async () => {
  const { mergeTarget } = await import(hook);
  const portfolio = mkdtempSync(join(tmpdir(), "pf-"));
  execFileSync("git", ["init", "-q", portfolio]); execFileSync("git", ["-C", portfolio, "remote", "add", "origin", "https://github.com/MrJarrad/jhd-portfolio.git"]);
  const b = (command, cwd = tmpdir()) => mergeTarget({ tool_name: "Bash", cwd, tool_input: { command } });
  assert.equal(b("gh api repos/MrJarrad/jhd-portfolio/pulls/7/merge \\\n  -X PUT -f merge_method=squash").pullNumber, 7);
  assert.equal(b("gh api -X PUT \\\n repos/MrJarrad/jhd-portfolio/pulls/7/merge").repo, "jhd-portfolio");
  assert.deepEqual(b("gh api -X PUT repos/{owner}/{repo}/pulls/8/merge", portfolio), { owner: "MrJarrad", repo: "jhd-portfolio", pullNumber: 8 });
  assert.equal(b("gh -R MrJarrad/jhd-portfolio api -X PUT repos/{owner}/{repo}/pulls/9/merge").repo, "jhd-portfolio");
  assert.equal(b("gh api repos/MrJarrad/jhd-portfolio/pulls/10/merge; gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/10/merge").pullNumber, 10);
  assert.deepEqual(b("gh pr merge https://github.com/MrJarrad/jhd-portfolio/pull/11 --squash"), { owner: "MrJarrad", repo: "jhd-portfolio", pullNumber: 11 });
  assert.deepEqual(b(`cd ${portfolio} && gh pr merge 12 --squash`), { owner: "MrJarrad", repo: "jhd-portfolio", pullNumber: 12 });
  assert.equal(b("GH_TOKEN=x gh pr merge 13 -R MrJarrad/jhd-portfolio").pullNumber, 13);
});

test("round 1 amber 2: a repo whose main has no docs inventory is skipped before any fetch", () => {
  const c = mkdtempSync(join(tmpdir(), "nodocs-"));
  git(c, "init", "-q", "-b", "main"); writeFileSync(join(c, "a.ts"), "a\n"); git(c, "add", "-A"); git(c, "commit", "-qm", "a");
  git(c, "remote", "add", "origin", "https://github.com/MrJarrad/discipline.git");
  assert.equal(bash("gh api -X PUT repos/MrJarrad/discipline/pulls/404/merge", { CARD_GATE_ROOT: c }).permissionDecision, "allow");
});
