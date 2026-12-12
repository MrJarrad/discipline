#!/usr/bin/env node
/* PreToolUse (Bash, and a GitHub MCP `merge_pull_request` call) — DISC-367 slice 2, DISC-431. A product-repo PR
   that changes a module its docs inventory maps to a feature merges only with that feature's card in the same PR (`hooks/scripts/card-gate.mjs`,
   escape `Card: no change — <reason>` in a commit message, reason echoed to the reviewer). The vault: silent. A repo with no
   docs inventory yet passes with a notice; a non-portfolio repo with no local clone passes with a notice.
   The hook has no GitHub access; like vault-pr-files it reads the PR from a local clone's `refs/pull/<n>/merge`.
   The clone is $JHD_PORTFOLIO_ROOT (portfolio) or $CARD_GATE_ROOT (others), else the hook's cwd when it is that
   repo's checkout, else /home/user/<repo> or the Mac path. For the portfolio, no readable clone denies; for every
   repo, a failed fetch or a crash once a merge is identified denies, naming the CLI to run by hand.
   Which merge a Bash command makes is read by the walker merge-review-gate uses (`mergeTargets` in
   lib/git-command-target.mjs): every merge in the line is checked, and a merge-shaped command whose PR cannot be
   told is refused with the form to use, never passed as unparsed. */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "card-gate.mjs");
const VAULT_CLI = resolve(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "vault-card-check.mjs");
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
/* DISC-407: repos whose feature cards live in the vault (vault-card-check project codes). */
const VAULT_CARDS = { "handoff-css": "ht", discipline: "dc", "jhd-design-system": "ds", "jhd-hoverboard": "hb" };
/* The vault clone, found as the code clone is: $VAULT_ROOT, the hook's cwd, /home/user/jhd-vault, the Mac path. */
const vaultClone = (cwd) => {
  const env = process.env.VAULT_ROOT;
  if (env) return existsSync(env) ? env : null; // an explicit root wins and is never second-guessed, as for the code clones
  const home = process.env.HOME || "";
  return [cwd, "/home/user/jhd-vault", `${home}/JHD/vault`].find((d) => isCloneOf(d, "MrJarrad", "jhd-vault")) || null;
};

/* DISC-407: a vault-card repo's merge needs every card its changed code maps to in the paired vault change
   (vault-card-check change --pr: the same-named vault branch, or a vault main commit naming the PR), or a commit
   carrying `Card: no change — <reason>`. No readable vault clone or no verdict denies, naming the CLI. */
const checkVaultCards = ({ t, owner, clone, repo, project, cwd }) => {
  const vault = vaultClone(cwd);
  const cli = (v) => `node ${VAULT_CLI} change --vault ${v} --project ${project} --repo ${repo}=${clone} --pr ${t.pullNumber}${t.expectedHeadSha ? ` --head ${t.expectedHeadSha}` : ""}`;
  const byHand = `run \`${cli(vault || "<vault clone>")}\` (exit 0 = every changed module's card is in the paired vault change), then merge.`;
  if (!vault) return { deny: `card-gate-merge: ${owner}/${t.repo}#${t.pullNumber} — no jhd-vault clone found to read the cards from (set VAULT_ROOT); ${byHand}` };
  const args = [VAULT_CLI, "change", "--vault", vault, "--project", project, "--repo", `${repo}=${clone}`, "--pr", String(t.pullNumber)];
  if (t.expectedHeadSha) args.push("--head", t.expectedHeadSha);
  const r = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 170000 });
  const v = JSON.parse(r.stdout || "{}").vaultCardCheck;
  if (!v) return { deny: `card-gate-merge: the vault card check produced no verdict (${(r.stderr || "").trim().split("\n")[0]}); ${byHand}` };
  if (v.ok) return v.exempt ? { notice: `card-gate-merge: ${repo}#${t.pullNumber} merges without a card change: ${v.exempt}` } : {};
  if (v.reason) return { deny: `card-gate-merge: ${owner}/${t.repo}#${t.pullNumber} — the vault cards could not be read: ${v.reason}; ${byHand}` };
  const parts = [
    ...v.missing.map((m) => `${m.card} (changed: ${m.modules.join(", ")})`),
    ...v.unmapped.map((u) => `${u} is in no feature: add it to the ${project}-inventory and its card`),
  ];
  return { deny: `card-gate-merge: ${owner}/${t.repo}#${t.pullNumber} changes behaviour without its card in the vault — ${parts.join("; ")}. Put the card in a vault branch named exactly like this PR's branch, or a vault commit naming \`${repo} #${t.pullNumber}\`; or a code commit message carrying \`Card: no change — <reason>\` if the behaviour did not change.` };
};

/* One merge's verdict: a deny reason, a notice to print, or nothing. */
const check = (t, cwd) => {
  if (t.refuse) return { deny: `card-gate-merge: ${t.refuse}.` };
  const repo = String(t.repo).toLowerCase();
  if (SKIP.has(repo)) return {};
  const owner = String(t.owner);
  const portfolio = repo === "jhd-portfolio";
  const how = (c) => `run \`node ${CLI} --repo ${c} --pr ${t.pullNumber}\` (exit 0 = every changed module's card is in the PR), then merge.`;
  let byHand = how(portfolio ? "<portfolio clone>" : `<${repo} clone>`);
  try {
    const env = portfolio ? process.env.JHD_PORTFOLIO_ROOT : process.env.CARD_GATE_ROOT;
    const home = process.env.HOME || "";
    const candidates = env ? [env] : [cwd, `/home/user/${repo}`, `${home}/JHD/${MAC[repo] || repo}/main`];
    const clone = candidates.find((d) => isCloneOf(d, owner, repo)) || (env && existsSync(env) ? env : null);
    if (!clone) {
      // Only the portfolio is known to carry cards today; another repo with no local clone is let through, said aloud.
      if (!portfolio) return { notice: `card-gate-merge: no local ${repo} clone, feature cards not checked for #${t.pullNumber}; ${byHand}` };
      return { deny: `card-gate-merge: ${owner}/${t.repo}#${t.pullNumber} — no jhd-portfolio clone found to read the PR from (set JHD_PORTFOLIO_ROOT); ${byHand}` };
    }
    byHand = how(clone);
    // Round 1 amber 2: a repo whose main carries no docs inventory (its cards live in the vault, DISC-399) is skipped
    // before any fetch, so a stale or failed fetch never refuses it. The portfolio always runs.
    if (VAULT_CARDS[repo]) return checkVaultCards({ t, owner, clone, repo, project: VAULT_CARDS[repo], cwd });
    if (!portfolio) {
      const known = ["origin/HEAD", "origin/main", "HEAD"].some((ref) => ["docs/features", "docs/site"].some((d) =>
        (spawnSync("git", ["-C", clone, "ls-tree", "--name-only", ref, `${d}/inventory.md`], { encoding: "utf8" }).stdout || "").trim()));
      if (!known) return {};
    }
    const args = [CLI, "--repo", clone, "--pr", String(t.pullNumber)];
    if (t.expectedHeadSha) args.push("--head", t.expectedHeadSha);
    const r = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 150000 });
    const v = JSON.parse(r.stdout || "{}").cardGate;
    if (!v) return { deny: `card-gate-merge: the gate produced no verdict (${(r.stderr || "").trim().split("\n")[0]}); ${byHand}` };
    if (v.ok) return v.notice && portfolio ? { notice: `card-gate-merge: ${v.notice}` } : {};
    if (v.reason) return { deny: `card-gate-merge: PR files unreadable or no card map — ${v.reason}; ${byHand}` };
    const parts = [
      ...v.missing.map((m) => `${m.card} (changed: ${m.modules.join(", ")})`),
      ...v.unmapped.map((u) => `${u} is in no feature: add it to the docs inventory and its card`),
    ];
    return { deny: `card-gate-merge: ${owner}/${t.repo}#${t.pullNumber} changes behaviour without its card — ${parts.join("; ")}. Update the card in this PR, or a commit message carrying \`Card: no change — <reason>\` if the behaviour did not change.` };
  } catch (e) {
    return { deny: `card-gate-merge: crashed (${e?.message}); ${byHand}` };
  }
};

const main = async () => {
  let input;
  try { input = JSON.parse(readFileSync(0, "utf8") || "{}"); } catch { process.exit(0); } // no tool call to read: merge-review-gate owns that refusal
  const tool = String(input.tool_name || "");
  let targets = [];
  try {
    if (tool === "Bash") {
      const { mergeTargets } = await import("../scripts/lib/git-command-target.mjs");
      targets = mergeTargets(String(input.tool_input?.command || ""), input.cwd || process.cwd());
    } else if (/merge_pull_request$/.test(tool)) {
      const t = input.tool_input || {};
      const sha = String(t.expectedHeadSha || "");
      targets = [t.repo && Number(t.pullNumber) > 0
        ? { owner: String(t.owner || "MrJarrad"), repo: String(t.repo), pullNumber: Number(t.pullNumber), ...(/^[0-9a-f]{40}$/.test(sha) ? { expectedHeadSha: sha } : {}) }
        : { refuse: `this ${tool} call names no repo or pull number, so the PR's cards cannot be read` }];
    }
  } catch (e) {
    deny(`card-gate-merge: could not read the command (${e?.message}); the call is refused until the gate runs cleanly.`);
  }
  const notices = [];
  for (const t of targets) {
    const v = check(t, input.cwd);
    if (v.deny) deny(v.deny);
    if (v.notice) notices.push(v.notice);
  }
  if (notices.length) console.log(JSON.stringify({ systemMessage: notices.join(" ") }));
};
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
