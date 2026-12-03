#!/usr/bin/env node
/* branch-retire — which remote branches are finished, and (with --apply) their removal.
   A branch is finished when the work on it has landed or been replaced; nothing is removed
   whose commits a pull request does not keep.

     node branch-retire.mjs --repo <owner/name> [--pr <n>] [--apply]

   --pr <n>   only the branches that carry pull request n's commits (run after n merges or closes)
   --apply    delete the branches marked retire (GitHub REST through gh); without it, a dry list

   Per branch, from GitHub alone:
     keep     the default branch; the head branch of an open pull request; a `preview/*` branch
              sitting on an open pull request's head commit (the current preview)
     retire   every pull request holding its head commit is merged or closed; or it is a
              `preview/*` branch behind an open pull request's head (a newer round replaced it);
              or its head is already in the default branch
     look     no pull request holds its head and the default branch does not: unmerged work
              with no other record, listed for a person, never deleted here

   Prints one JSON line {"branchRetire":{"repo","retire":[{name,sha,why}],"look":[...],"kept":n,
   "deleted":[...],"refused":[{name,why}]}}; each deleted branch's sha is in the line, and its
   commits stay reachable through its pull request. Exit 0, or 3 when a delete was refused
   (a cloud thread without delete rights hands the same command to a Remote Control session). */
import { execFileSync } from "node:child_process";

/* Pure: one branch's fate. pulls: the pull requests holding its head commit
   [{number, state, merged, headRef, headSha}]; inDefault: its head is in the default branch. */
export function fate(branch, { pulls = [], inDefault = false, defaultBranch = "main" } = {}) {
  const { name, sha } = branch;
  if (name === defaultBranch) return { action: "keep", why: "the default branch" };
  const open = pulls.filter((p) => p.state === "open");
  const own = open.find((p) => p.headRef === name);
  if (own) return { action: "keep", why: `head of open #${own.number}` };
  if (open.length) {
    if (!name.startsWith("preview/")) return { action: "keep", why: `carries commits of open #${open[0].number}` };
    const current = open.find((p) => p.headSha === sha);
    return current ? { action: "keep", why: `the current preview of open #${current.number}` } : { action: "retire", why: `a newer round of #${open[0].number} replaced this preview` };
  }
  if (pulls.length) return { action: "retire", why: `#${pulls.map((p) => p.number).join(", #")} ${pulls.every((p) => p.merged) ? "merged" : "merged or closed"}` };
  if (inDefault) return { action: "retire", why: `already in ${defaultBranch}` };
  return { action: "look", why: "unmerged work with no pull request" };
}

export function retire({ repo, pr, apply = false, gh }) {
  const api = (path, ...flags) => JSON.parse(gh(["api", ...flags, path]) || "null");
  const pages = (path) => { const rows = []; for (let page = 1; page <= 100; page++) { const got = api(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`); rows.push(...got); if (got.length < 100) break; } return rows; };
  const defaultBranch = api(`repos/${repo}`).default_branch;
  const shape = (p) => ({ number: p.number, state: p.state, merged: Boolean(p.merged_at), headRef: p.head?.ref, headSha: p.head?.sha });
  let branches = pages(`repos/${repo}/branches`).map((b) => ({ name: b.name, sha: b.commit.sha }));
  let fixed = null;
  if (pr) {
    const one = shape(api(`repos/${repo}/pulls/${pr}`));
    const shas = new Set([one.headSha, ...pages(`repos/${repo}/pulls/${pr}/commits`).map((c) => c.sha)]);
    branches = branches.filter((b) => shas.has(b.sha));
    fixed = [one];
  }
  const out = { repo, retire: [], look: [], kept: 0, deleted: [], refused: [] };
  for (const b of branches) {
    let f = fate(b, { defaultBranch });
    if (f.action !== "keep") {
      const pulls = fixed || api(`repos/${repo}/commits/${b.sha}/pulls`).map(shape);
      const inDefault = !pulls.length && ["behind", "identical"].includes(api(`repos/${repo}/compare/${encodeURIComponent(defaultBranch)}...${b.sha}`).status);
      f = fate(b, { pulls, inDefault, defaultBranch });
    }
    if (f.action === "keep") out.kept++;
    else out[f.action].push({ ...b, why: f.why });
  }
  if (apply) for (const b of out.retire) {
    try { gh(["api", "-X", "DELETE", `repos/${repo}/git/refs/heads/${b.name.split("/").map(encodeURIComponent).join("/")}`]); out.deleted.push(b.name); }
    catch (e) { out.refused.push({ name: b.name, why: String(e.stderr || e.message).trim().split("\n")[0] }); }
  }
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("branch-retire.mjs")) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
  const repo = arg("--repo"), pr = arg("--pr") && Number(arg("--pr"));
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || "") || (arg("--pr") && !(pr > 0))) { console.error("usage: node branch-retire.mjs --repo <owner/name> [--pr <n>] [--apply]"); process.exit(2); }
  const gh = (a) => execFileSync("gh", a, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  try {
    const out = retire({ repo, pr, apply: process.argv.includes("--apply"), gh });
    console.log(JSON.stringify({ branchRetire: out }));
    process.exit(out.refused.length ? 3 : 0);
  } catch (e) { console.error(`branch-retire: ${String(e.stderr || e.message).trim().split("\n")[0]}`); process.exit(2); }
}
