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

/* Shell words of a command line, split into simple commands. Quoted text stays one word and never starts a command;
   heredoc bodies are dropped; `\`-newline joins lines; `;`, `&&`, `||`, `|`, `&` and newlines end a command.
   Good enough to tell `gh pr merge 5` (a merge) from `grep "gh pr merge"` or a note that mentions one (round 1 red). */
export function simpleCommands(cmd) {
  const src = String(cmd).replace(/\\\r?\n/g, " ");
  const out = [];
  let words = [], w = null, i = 0, heredocs = [];
  const endWord = () => { if (w !== null) words.push(w); w = null; };
  const endCmd = () => { endWord(); if (words.length) out.push(words); words = []; };
  while (i < src.length) {
    const c = src[i];
    if (c === "'" ) { const j = src.indexOf("'", i + 1); w = (w ?? "") + src.slice(i + 1, j < 0 ? src.length : j); i = j < 0 ? src.length : j + 1; continue; }
    if (c === '"') { let j = i + 1, t = ""; while (j < src.length && src[j] !== '"') { if (src[j] === "\\" && j + 1 < src.length) j++; t += src[j++]; } w = (w ?? "") + t; i = j + 1; continue; }
    if (c === "\\" && i + 1 < src.length) { w = (w ?? "") + src[i + 1]; i += 2; continue; }
    if (c === "<" && src[i + 1] === "<" && src[i + 2] !== "<") {
      const m = /^<<-?\s*(['"]?)([\w.-]+)\1/.exec(src.slice(i));
      if (m) { endWord(); heredocs.push(m[2]); i += m[0].length; continue; }
    }
    if (c === "\n") {
      endCmd();
      i++;
      for (const tag of heredocs) { const re = new RegExp(`^[\\t ]*${tag}[\\t ]*$`, "m"); const rest = src.slice(i); const m = re.exec(rest); i = m ? i + m.index + m[0].length : src.length; }
      heredocs = [];
      continue;
    }
    if (c === ";" || c === "|" || c === "&" || c === "(" || c === ")") { endCmd(); i++; continue; }
    if (/\s/.test(c)) { endWord(); i++; continue; }
    if (c === "#" && w === null) { while (i < src.length && src[i] !== "\n") i++; continue; }
    w = (w ?? "") + c; i++;
  }
  endCmd();
  return out;
}

const originOf = (dir) => {
  const url = spawnSync("git", ["-C", dir || ".", "remote", "get-url", "origin"], { encoding: "utf8" }).stdout || "";
  return (/github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?\s*$/.exec(url.trim()) || []).slice(1);
};
const slugOf = (v) => (/^(?:https:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(v || "") || []).slice(1);

/* The merge a tool call makes, as { owner, repo, pullNumber, expectedHeadSha }, or null when it makes none.
   A Bash command counts when one of its simple commands runs gh (after env assignments) as: `gh api` with PUT to
   repos/<o>/<r>/pulls/<n>/merge or …/ccr/auto_merge (`{owner}/{repo}` read from the repo gh would use), or
   `gh pr merge <n|URL>`. The repo is -R/--repo, else the URL, else the origin of the directory the command runs in
   (the hook's cwd, moved by any `cd <dir>` earlier in the same line). A GET is not a merge. */
export function mergeTarget(input) {
  if (input.tool_name !== "Bash") return input.tool_input || null;
  let dir = input.cwd || ".";
  for (const raw of simpleCommands(input.tool_input?.command || "")) {
    let words = raw;
    while (words.length && /^[A-Za-z_]\w*=/.test(words[0])) words = words.slice(1);
    if (words[0] === "cd") { if (words[1]) dir = resolve(dir, words[1].replace(/^~(?=\/|$)/, process.env.HOME || "~")); continue; }
    if (words[0] !== "gh") continue;
    let rest = words.slice(1), slug = [];
    const take = (k) => { const at = rest.findIndex((x) => x === k || x.startsWith(`${k}=`)); if (at < 0) return; const v = rest[at].includes("=") ? rest[at].split("=").slice(1).join("=") : rest[at + 1]; rest.splice(at, rest[at].includes("=") ? 1 : 2); return v; };
    const repoFlag = take("-R") ?? take("--repo");
    if (repoFlag) slug = slugOf(repoFlag);
    const here = () => (slug.length ? slug : originOf(dir));
    if (rest[0] === "api") {
      const method = (take("-X") ?? take("--method") ?? "").toUpperCase();
      const path = rest.slice(1).find((x) => /pulls\/\d+\/(?:merge|ccr\/auto_merge)\b/.test(x));
      if (!path || method !== "PUT") continue;
      const m = /(?:^|\/)repos\/([^/\s]+)\/([^/\s]+)\/pulls\/(\d+)\//.exec(path);
      if (!m) continue;
      const [o, r] = here();
      const owner = m[1] === "{owner}" ? o : m[1], repo = m[2] === "{repo}" ? r : m[2];
      const sha = rest.map((x) => /^sha=([0-9a-f]{40})$/.exec(x)?.[1]).find(Boolean);
      return { owner, repo, pullNumber: Number(m[3]), ...(sha ? { expectedHeadSha: sha } : {}) };
    }
    if (rest[0] === "pr" && rest[1] === "merge") {
      const args = rest.slice(2).filter((x) => !x.startsWith("-"));
      const url = args.map((x) => /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/.exec(x)).find(Boolean);
      if (url) return { owner: url[1], repo: url[2], pullNumber: Number(url[3]) };
      const n = args.map((x) => /^#?(\d+)$/.exec(x)?.[1]).find(Boolean);
      const [o, r] = here();
      /* An unnumbered `gh pr merge` merges the branch's PR: the number is unknown, so a portfolio one is refused below. */
      if (o) return { owner: o, repo: r, pullNumber: n ? Number(n) : undefined };
    }
  }
  return null;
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
  // Round 1 amber 2: a repo whose main carries no docs inventory (its cards live in the vault, DISC-399) is skipped
  // before any fetch, so a stale or failed fetch never refuses it. The portfolio always runs.
  if (!portfolio) {
    const known = ["origin/HEAD", "origin/main", "HEAD"].some((ref) => ["docs/features", "docs/site"].some((d) =>
      (spawnSync("git", ["-C", clone, "ls-tree", "--name-only", ref, `${d}/inventory.md`], { encoding: "utf8" }).stdout || "").trim()));
    if (!known) process.exit(0);
  }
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
