#!/usr/bin/env node
// preview-check — the gate before a preview link reaches the operator (DISC-429). It asks the preview
// itself which build it serves (`/api/build`: commit, branch, builtAt, written at build time) and passes
// only when that commit is the branch's head on GitHub AND main is fully inside it. A green check run or a
// 200 proves nothing about the served build (lessons 2026-10-05, -10-11, -10-14, -10-17); a preview cut
// before a merged fix shows the fix missing (19 of 80 preview builds, 24-30 Nov).
// Scope (DISC-460, 6 Dec): a fresh build can still carry a branch's leftover trials. A Time Circuits preview
// passed the freshness check while its branch also carried four unrelated preview-only trials and an older light
// build, so its glow burst did not match preview.jarrad.design. So a branch preview passes only when it is the
// head of an open PR and every file it changes from main matches a glob on that PR's "Preview scope:" line.
//   node preview-check.mjs --url <preview url> --slug <owner/repo> [--base main]
// Exit 0 send the link · 1 not the branch head (still building, or an old link) · 2 main not inside it ·
//      3 could not read (no /api/build, GitHub unreadable) · 4 changes files outside its declared scope, or
//      declares none. The send hook runs this on every send.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { realpathSync } from "node:fs";
import { loadRoutes, stampedSlug } from "./lib/preview-routes.mjs";

export const EXIT = { OK: 0, NOT_HEAD: 1, BEHIND_BASE: 2, UNREADABLE: 3, OUT_OF_SCOPE: 4 };
const MAX_FILES = 300; // GitHub's compare lists at most 300 files: a longer list cannot be checked whole
const short = (s) => String(s).slice(0, 7);

/** The globs on every "Preview scope:" line of a PR body (comma or space separated, backticks allowed). A token
    that is not a path (prose after the globs) is dropped; a trailing full stop or semicolon is trimmed. */
export function scopeGlobs(body) {
  return [...String(body ?? "").matchAll(/^\s*[-*]?\s*\**preview scope\**:\**\s*(.+)$/gim)]
    .flatMap((m) => m[1].split(/[\s,]+/))
    .map((g) => g.replace(/^`|`$/g, "").replace(/[.;:]+$/, "").trim())
    .filter((g) => /^[\w*?.\/@-]+$/.test(g) && /[/.*]/.test(g));
}

/** A glob that starts with a wildcard names no folder or file, so it could cover anything: never a scope. */
export const tooBroad = (glob) => /^[*?]/.test(glob);

/** A path glob as a RegExp: `**` any depth, `*` and `?` within one path segment. */
export function globRe(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      i++;
      if (glob[i + 1] === "/") { i++; re += "(?:.*/)?"; } else re += ".*";
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** The open PR this preview stands for: the one whose head branch is the served branch, else the one whose
    head is the served commit. A preview of an older commit, or of a commit several PRs merely contain, has none. */
export function previewPr(prs, served) {
  const open = (prs ?? []).filter((p) => p.state === "open");
  return open.find((p) => p.head?.ref === served.branch) ?? open.find((p) => p.head?.sha === served.commit) ?? null;
}

/** files: paths the branch changes from base · globs: its declared scope → the files no glob covers. */
export function outOfScope(files, globs) {
  const res = globs.map(globRe);
  return files.filter((f) => !res.some((r) => r.test(f)));
}

/** served: { commit, branch } from /api/build · branchHead(branch) → sha · compare(base, sha) → { behind, files }
    · pullsFor(sha) → { prs } (open and closed PRs containing the commit) */
export function judgePreview({ served, base = "main", branchHead, compare, pullsFor }) {
  if (!served?.commit || !served?.branch) return { code: EXIT.UNREADABLE, message: "the preview has no build stamp (/api/build): this product does not stamp its builds yet, or this branch predates the stamp (merge main in and push), so its link cannot be checked" };
  const head = branchHead(served.branch);
  if (!head.ok) return { code: EXIT.UNREADABLE, message: `could not read ${served.branch} on GitHub: ${head.error}` };
  if (head.sha !== served.commit) {
    return { code: EXIT.NOT_HEAD, message: `the preview serves ${short(served.commit)} but ${served.branch} is at ${short(head.sha)}: the new build has not landed yet, or this is an old link. Do not send it; check again once the build for ${short(head.sha)} is served` };
  }
  if (served.branch === base) return { code: EXIT.OK, message: `serves ${short(served.commit)}, the head of ${base}` };
  const cmp = compare(base, served.commit);
  if (!cmp.ok) return { code: EXIT.UNREADABLE, message: `could not compare ${base} with ${short(served.commit)}: ${cmp.error}` };
  if (cmp.behind > 0) {
    return { code: EXIT.BEHIND_BASE, message: `the preview serves ${served.branch} at ${short(served.commit)}, which lacks ${cmp.behind} commit(s) already on ${base}, so fixed issues can show again. Merge ${base} into ${served.branch}, push, and check again` };
  }
  return judgeScope({ served, base, files: cmp.files, pullsFor });
}

function judgeScope({ served, base, files, pullsFor }) {
  if (!Array.isArray(files)) return { code: EXIT.UNREADABLE, message: `could not list the files ${served.branch} changes from ${base}` };
  if (files.length >= MAX_FILES) return { code: EXIT.OUT_OF_SCOPE, message: `${served.branch} changes ${files.length}+ files from ${base}, more than can be checked against a scope: a preview for his look changes only what it is for. Cut a branch from ${base} with just that change` };
  const pulls = pullsFor(served.commit);
  if (!pulls.ok) return { code: EXIT.UNREADABLE, message: `could not read the PRs for ${short(served.commit)}: ${pulls.error}` };
  const pr = previewPr(pulls.prs, served);
  if (!pr) return { code: EXIT.OUT_OF_SCOPE, message: `${short(served.commit)} is not the head of any open PR, so nothing says what this preview is meant to change. Push the preview from the head of the work's open PR (its body carries the "Preview scope:" line), or open one` };
  const globs = scopeGlobs(pr.body);
  if (!globs.length) return { code: EXIT.OUT_OF_SCOPE, message: `PR #${pr.number} has no "Preview scope:" line, so the preview's differences from ${base} cannot be checked. Add one to its body naming the files this change is for (globs, e.g. Preview scope: src/lib/time-circuits-*.ts), then check again` };
  const broad = globs.filter(tooBroad);
  if (broad.length) return { code: EXIT.OUT_OF_SCOPE, message: `PR #${pr.number}'s Preview scope has ${broad.join(" ")}, which starts with a wildcard and so covers anything. Name the folders or files this change is for (e.g. src/lib/time-circuits-*.ts, rebuild/**)` };
  const extra = outOfScope(files, globs);
  if (extra.length) {
    const list = extra.slice(0, 8).join(", ") + (extra.length > 8 ? ` and ${extra.length - 8} more` : "");
    return { code: EXIT.OUT_OF_SCOPE, message: `${served.branch} also changes ${extra.length} file(s) outside PR #${pr.number}'s Preview scope (${globs.join(" ")}): ${list}. Those would show him differences from ${base} that are not this change (leftover trials, an older branch's settings). Take them out of the branch, or cut a fresh branch from ${base} with only this change; widen the scope only if they are part of it` };
  }
  return { code: EXIT.OK, message: `serves ${short(served.commit)}, the head of ${served.branch}, with all of ${base} inside it; it differs from ${base} only in PR #${pr.number}'s Preview scope (${globs.join(" ")}), so name those differences in the message` };
}


const gh = (path) => {
  const r = spawnSync("gh", ["api", path], { encoding: "utf8" });
  if (r.status !== 0) return { ok: false, error: (r.stderr || "gh failed").trim().split("\n")[0] };
  try { return { ok: true, body: JSON.parse(r.stdout) }; } catch { return { ok: false, error: "unparseable GitHub reply" }; }
};

async function main(args) {
  const get = (f) => { const i = args.indexOf(f); return i === -1 ? undefined : args[i + 1]; };
  const url = get("--url"), base = get("--base") ?? "main";
  const routes = loadRoutes();
  const slug = get("--slug") ?? (url && stampedSlug(url, routes));
  if (args.includes("--help") || !url || !slug) {
    console.error(`Usage: node preview-check.mjs --url <preview url> [--slug <owner/repo>] [--base main]\n${url && !slug ? (routes ? "That link is on no project's preview-stamp hosts (its brief, vault projects/<p>/<p>-brief.md); pass --slug to check it anyway.\n" : "No project brief could be read (vault clone or mirror), so the link's repo is unknown; pass --slug.\n") : ""}Exit 0 send the link · 1 not the branch head · 2 base not inside it · 3 could not read · 4 outside its Preview scope.`);
    process.exit(args.includes("--help") ? 0 : EXIT.UNREADABLE);
  }
  const origin = new URL(url).origin;
  let served = null;
  try {
    // A preview now and then answers with a 5xx the build did not cause (DISC-563, PF-1919): asked once more before it counts.
    let res = await fetch(`${origin}/api/build`, { cache: "no-store" });
    if (res.status >= 500) { await new Promise((r) => setTimeout(r, 2000)); res = await fetch(`${origin}/api/build`, { cache: "no-store" }); }
    if (res.ok) served = await res.json();
  } catch (e) {
    console.error(`could not reach ${origin}/api/build: ${e.message} (in a cloud session run with NODE_USE_ENV_PROXY=1)`);
    process.exit(EXIT.UNREADABLE);
  }
  const res = judgePreview({
    served,
    base,
    branchHead: (b) => { const r = gh(`repos/${slug}/commits/${encodeURIComponent(b)}`); return r.ok ? { ok: true, sha: r.body.sha } : r; },
    compare: (b, sha) => { const r = gh(`repos/${slug}/compare/${encodeURIComponent(b)}...${sha}?per_page=1`); return r.ok ? { ok: true, behind: r.body.behind_by, files: (r.body.files ?? []).map((f) => f.filename) } : r; },
    pullsFor: (sha) => { const r = gh(`repos/${slug}/commits/${sha}/pulls?per_page=100`); return r.ok ? { ok: true, prs: r.body } : r; },
  });
  (res.code === EXIT.OK ? console.log : console.error)(`preview-check: ${origin}: ${res.message}`);
  process.exit(res.code);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) main(process.argv.slice(2));
