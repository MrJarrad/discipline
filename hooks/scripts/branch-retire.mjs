#!/usr/bin/env node
/* branch-retire — which remote branches are finished, and (with --apply) their removal.
   A branch is finished when the work on it has landed or been replaced; nothing is removed
   whose commits a merged pull request, an open pull request or the default branch does not keep.

     node branch-retire.mjs --repo <owner/name> [--pr <n>] [--apply]

   --pr <n>   only the branches that carry pull request n's commits (run after n merges or closes)
   --apply    delete the branches marked retire (GitHub REST through gh); without it, a dry list

   Per branch, from GitHub alone:
     keep     the default branch; a protected branch; a branch named by a `keepBranches` glob in the
              repo's `.repo-clean.json`; the head branch of an open pull request, and any other
              branch carrying an open pull request's commits; a `preview/*` branch sitting on an
              open pull request's head commit (the current preview)
     retire   a merged pull request holds its head commit and no open one does; or it is a
              `preview/*` branch behind an open pull request's head (a newer round replaced it);
              or its head is already in the default branch
     look     nothing merged holds its head and the default branch does not (work never opened
              as a pull request, or one closed without merging): listed for a person, never
              deleted here

   Prints one JSON line {"branchRetire":{"repo","retire":[{name,sha,why}],"look":[...],"kept":n,
   "deleted":[...],"refused":[{name,why}]}}; each deleted branch's sha is in the line. GitHub is
   asked about 8 branches at a time and deletes 4 at a time, so a repo with a thousand branches
   takes minutes, not a quarter of an hour. Exit 0, or 3 when a delete was refused
   (a cloud thread without delete rights hands the same command to a Remote Control session). */
import { execFile } from "node:child_process";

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
  const landed = pulls.filter((p) => p.merged);
  if (landed.length) return { action: "retire", why: `#${landed.map((p) => p.number).join(", #")} merged` };
  if (inDefault) return { action: "retire", why: `already in ${defaultBranch}` };
  return { action: "look", why: pulls.length ? `#${pulls[0].number} closed without merging` : "unmerged work with no pull request" };
}

/* `keepBranches` globs from the repo's `.repo-clean.json` on its default branch (`*` stays in one segment, `**` crosses them). */
const globRe = (g) => new RegExp("^" + g.split("**").map((p) => p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")).join(".*") + "$");

/* Runs fn over items, n at a time, results in order. */
async function pool(items, n, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } }));
  return out;
}

/* gh: (args) => stdout, plain or as a promise. */
export async function retire({ repo, pr, apply = false, gh }) {
  const api = async (path, ...flags) => JSON.parse((await gh(["api", ...flags, path])) || "null");
  const pages = async (path) => { const rows = []; for (let page = 1; page <= 100; page++) { const got = await api(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`); rows.push(...got); if (got.length < 100) break; } return rows; };
  const defaultBranch = (await api(`repos/${repo}`)).default_branch;
  const shape = (p) => ({ number: p.number, state: p.state, merged: Boolean(p.merged_at), headRef: p.head?.ref, headSha: p.head?.sha });
  let keep = [];
  try { keep = (JSON.parse(Buffer.from(String((await api(`repos/${repo}/contents/.repo-clean.json?ref=${encodeURIComponent(defaultBranch)}`)).content || ""), "base64").toString("utf8")).keepBranches || []).map(globRe); }
  catch (e) { if (!/404|Not Found|no route/i.test(String(e.stderr || e.message))) throw e; }
  let branches = (await pages(`repos/${repo}/branches`)).map((b) => ({ name: b.name, sha: b.commit.sha, protected: Boolean(b.protected) }));
  let merged = null;
  if (pr) {
    merged = shape(await api(`repos/${repo}/pulls/${pr}`));
    const shas = new Set([merged.headSha, ...(await pages(`repos/${repo}/pulls/${pr}/commits`)).map((c) => c.sha)]);
    branches = branches.filter((b) => shas.has(b.sha));
  }
  const out = { repo, retire: [], look: [], kept: 0, deleted: [], refused: [] };
  const fates = await pool(branches, 8, async ({ protected: guarded, ...b }) => {
    let f = fate(b, { defaultBranch });
    if (f.action !== "keep" && (guarded || keep.some((re) => re.test(b.name)))) f = { action: "keep", why: guarded ? "a protected branch" : "named in .repo-clean.json keepBranches" };
    if (f.action !== "keep") {
      // Every pull request holding this head, always asked of GitHub: with --pr, another open one may hold the same branch.
      const pulls = (await api(`repos/${repo}/commits/${b.sha}/pulls`)).map(shape);
      if (merged && !pulls.some((p) => p.number === merged.number)) pulls.push(merged);
      const inDefault = !pulls.length && ["behind", "identical"].includes((await api(`repos/${repo}/compare/${encodeURIComponent(defaultBranch)}...${b.sha}`)).status);
      f = fate(b, { pulls, inDefault, defaultBranch });
    }
    return { b, f };
  });
  for (const { b, f } of fates) {
    if (f.action === "keep") out.kept++;
    else out[f.action].push({ ...b, why: f.why });
  }
  if (apply) {
    const done = await pool(out.retire, 4, async (b) => {
      try { await gh(["api", "-X", "DELETE", `repos/${repo}/git/refs/heads/${b.name.split("/").map(encodeURIComponent).join("/")}`]); return null; }
      catch (e) { return String(e.stderr || e.message).trim().split("\n")[0]; }
    });
    out.retire.forEach((b, i) => (done[i] === null ? out.deleted.push(b.name) : out.refused.push({ name: b.name, why: done[i] })));
  }
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("branch-retire.mjs")) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
  const repo = arg("--repo"), pr = arg("--pr") && Number(arg("--pr"));
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || "") || (arg("--pr") && !(pr > 0))) { console.error("usage: node branch-retire.mjs --repo <owner/name> [--pr <n>] [--apply]"); process.exit(2); }
  const gh = (a) => new Promise((ok, no) => execFile("gh", a, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => (err ? no(Object.assign(err, { stderr })) : ok(stdout))));
  try {
    const out = await retire({ repo, pr, apply: process.argv.includes("--apply"), gh });
    console.log(JSON.stringify({ branchRetire: out }));
    process.exit(out.refused.length ? 3 : 0);
  } catch (e) { console.error(`branch-retire: ${String(e.stderr || e.message).trim().split("\n")[0]}`); process.exit(2); }
}
