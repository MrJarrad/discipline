#!/usr/bin/env node
/* PreToolUse (mcp__github__merge_pull_request, and Bash for a `gh` merge) — DISC-367 slice 2, DISC-431. A product-repo PR
   that changes a module its docs inventory maps to a feature merges only with that feature's card in the same PR (`hooks/scripts/card-gate.mjs`,
   escape `Card: no change — <reason>` in a commit message, reason echoed to the reviewer). The vault: silent. A repo with no
   docs inventory yet passes with a notice; a non-portfolio repo with no local clone passes with a notice.
   The hook has no GitHub access; like vault-pr-files it reads the PR from a local clone's `refs/pull/<n>/merge`.
   The clone is $JHD_PORTFOLIO_ROOT (portfolio) or $CARD_GATE_ROOT (others), else the hook's cwd when it is that
   repo's checkout, else /home/user/<repo> or the Mac path. For the portfolio, no readable clone denies; for every
   repo, a failed fetch or a crash once a merge is identified denies, naming the CLI to run by hand.
   DISC-431: cloud threads have no GitHub MCP and merge with `gh api -X PUT repos/<o>/<r>/pulls/<n>/merge` (or the
   `ccr/auto_merge` PUT); on the Mac it can be `gh pr merge <n>`. Those Bash commands are read as the same merge
   (`mergeTarget`), so the gate no longer misses every cloud merge (38 portfolio merges skipped it, 26 Nov-1 Dec). */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "card-gate.mjs");
const deny = (reason) => {
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
  process.exit(0);
};
/* True when dir is a git checkout whose origin is github.com/<owner>/<repo>. */
const isCloneOf = (dir, owner, repo) => {
  if (!dir || !existsSync(dir)) return false;
  const r = spawnSync("git", ["-C", dir, "remote", "get-url", "origin"], { encoding: "utf8" });
  const want = new RegExp(`[/:]${owner}\\/${repo}(?:\\.git)?\\/?$`, "i");
  return r.status === 0 && want.test(r.stdout.trim());
};
/* Mac homes that are not ~/JHD/<repo>/main (vault CLAUDE.md, Mac paths). */
const MAC = { "jhd-portfolio": "portfolio", "capture-app": "capture", discipline: "ai/discipline" };
/* DISC-431: every product repo, not the vault (its merges have their own gate). */
const SKIP = new Set(["jhd-vault"]);

/* The merge a tool call makes, as { owner, repo, pullNumber, expectedHeadSha }, or null when it makes none.
   A Bash command counts only as a gh write that merges: `gh api` with PUT to pulls/<n>/merge or
   pulls/<n>/ccr/auto_merge, or `gh pr merge <n>` (repo from -R/--repo, else the cwd's origin). A GET is not a merge. */
export function mergeTarget(input) {
  if (input.tool_name !== "Bash") return input.tool_input || null;
  const cmd = String(input.tool_input?.command || "");
  const api = /\bgh\s+api\b[^\n;&|]*?\brepos\/([\w.-]+)\/([\w.-]+)\/pulls\/(\d+)\/(?:merge|ccr\/auto_merge)\b[^\n;&|]*/.exec(cmd);
  if (api) {
    if (!/(?:-X|--method)[\s=]*['"]?PUT\b/i.test(api[0])) return null;
    const sha = /\bsha=([0-9a-f]{40})\b/.exec(api[0]);
    return { owner: api[1], repo: api[2], pullNumber: Number(api[3]), ...(sha ? { expectedHeadSha: sha[1] } : {}) };
  }
  const pr = /\bgh\s+pr\s+merge\b([^\n;&|]*)/.exec(cmd);
  if (!pr) return null;
  const n = /(?:^|\s)#?(\d+)\b/.exec(pr[1].replace(/(?:-R|--repo)[\s=]+\S+/g, " "));
  const slug = /(?:-R|--repo)[\s=]+['"]?(?:https:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?['"]?(?:\s|$)/.exec(pr[1]);
  const origin = slug ? null : spawnSync("git", ["-C", input.cwd || ".", "remote", "get-url", "origin"], { encoding: "utf8" }).stdout || "";
  const o = slug ? [slug[1], slug[2]] : (/github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?\s*$/.exec(origin) || []).slice(1);
  /* An unnumbered `gh pr merge` merges the branch's PR: the number is unknown, so a portfolio one is refused below. */
  return o.length ? { owner: o[0], repo: o[1], pullNumber: n ? Number(n[1]) : undefined } : null;
}

const main = () => {
  let input, t;
  try { input = JSON.parse(readFileSync(0, "utf8") || "{}"); t = mergeTarget(input); }
  catch (e) {
    if (input?.tool_name === "Bash" || !input) process.exit(0); // never block ordinary shell work on a parse slip
    deny(`card-gate-merge: unreadable merge call (${e?.message})`);
  }
  if (!t || !t.repo || SKIP.has(String(t.repo).toLowerCase())) process.exit(0);
  try {
  const repo = String(t.repo).toLowerCase();
  const owner = String(t.owner || "MrJarrad");
  const portfolio = repo === "jhd-portfolio";
  if (!t.pullNumber) {
    if (!portfolio) process.exit(0);
    deny("card-gate-merge: name the PR number in the merge command (`gh pr merge <n>`), so the gate can read that PR's cards.");
  }
  const how = (c) => `run \`node ${CLI} --repo ${c} --pr ${t.pullNumber}\` (exit 0 = every changed module's card is in the PR), then merge.`;
  let byHand = how(portfolio ? "<portfolio clone>" : `<${repo} clone>`);
  const env = portfolio ? process.env.JHD_PORTFOLIO_ROOT : process.env.CARD_GATE_ROOT;
  const home = process.env.HOME || "";
  const candidates = env ? [env] : [input.cwd, `/home/user/${repo}`, `${home}/JHD/${MAC[repo] || repo}/main`];
  const clone = candidates.find((d) => isCloneOf(d, owner, repo)) || (env && existsSync(env) ? env : null);
  if (!clone) {
    // Only the portfolio is known to carry cards today; another repo with no local clone is let through, said aloud.
    if (!portfolio) { console.log(JSON.stringify({ systemMessage: `card-gate-merge: no local ${repo} clone, feature cards not checked for #${t.pullNumber}; ${byHand}` })); process.exit(0); }
    deny(`card-gate-merge: ${owner}/${t.repo}#${t.pullNumber} — no jhd-portfolio clone found to read the PR from (set JHD_PORTFOLIO_ROOT); ${byHand}`);
  }
  byHand = how(clone);
  const args = [CLI, "--repo", clone, "--pr", String(t.pullNumber)];
  if (/^[0-9a-f]{40}$/.test(String(t.expectedHeadSha || ""))) args.push("--head", t.expectedHeadSha);
  const r = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 150000 });
  const v = JSON.parse(r.stdout || "{}").cardGate;
  if (!v) deny(`card-gate-merge: the gate produced no verdict (${(r.stderr || "").trim().split("\n")[0]}); ${byHand}`);
  if (v.ok) {
    // Repos whose cards live in the vault (vault-card-check, DISC-399/407) have no in-repo inventory: no notice there.
    if (v.notice && portfolio) console.log(JSON.stringify({ systemMessage: `card-gate-merge: ${v.notice}` }));
    process.exit(0);
  }
  if (v.reason) deny(`card-gate-merge: PR files unreadable or no card map — ${v.reason}; ${byHand}`);
  const parts = [
    ...v.missing.map((m) => `${m.card} (changed: ${m.modules.join(", ")})`),
    ...v.unmapped.map((u) => `${u} is in no feature: add it to the docs inventory and its card`),
  ];
  deny(`card-gate-merge: ${owner}/${t.repo}#${t.pullNumber} changes behaviour without its card — ${parts.join("; ")}. Update the card in this PR, or a commit message carrying \`Card: no change — <reason>\` if the behaviour did not change.`);
} catch (e) {
  deny(`card-gate-merge: crashed (${e?.message}); run the CLI by hand: node ${CLI} --repo <clone> --pr <n>`);
  }
};
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
