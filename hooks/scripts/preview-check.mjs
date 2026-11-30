#!/usr/bin/env node
// preview-check — the gate before a preview link reaches the operator (DISC-428). It asks the preview
// itself which build it serves (`/api/build`: commit, branch, builtAt, written at build time) and passes
// only when that commit is the branch's head on GitHub AND main is fully inside it. A green check run or a
// 200 proves nothing about the served build (lessons 2026-10-05, -10-11, -10-14, -10-17); a preview cut
// before a merged fix shows the fix missing (19 of 80 preview builds, 24-30 Nov).
//   node preview-check.mjs --url <preview url> --slug <owner/repo> [--base main]
// Exit 0 send the link · 1 not the branch head (still building, or an old link) · 2 main not inside it ·
//      3 could not read (no /api/build, GitHub unreadable). A pass is recorded for the send hook.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

export const EXIT = { OK: 0, NOT_HEAD: 1, BEHIND_BASE: 2, UNREADABLE: 3 };
const short = (s) => String(s).slice(0, 7);

/** Previews of products that stamp their builds. A link to any of these must pass this check before it is sent. */
export const STAMPED = [
  { host: /^preview-[a-z0-9-]+-jhd-preview-staging\.jh-229\.workers\.dev$/, slug: "MrJarrad/jhd-portfolio" },
  { host: /^preview\.jarrad\.design$/, slug: "MrJarrad/jhd-portfolio" },
];
export const stampedSlug = (url) => {
  try { const h = new URL(url).hostname; return STAMPED.find((s) => s.host.test(h))?.slug ?? null; } catch { return null; }
};

/** served: { commit, branch } from /api/build · branchHead(branch) → sha · compare(base, sha) → { behind } */
export function judgePreview({ served, base = "main", branchHead, compare }) {
  if (!served?.commit || !served?.branch) return { code: EXIT.UNREADABLE, message: "the preview has no build stamp (/api/build): this product does not stamp its builds yet, so its link cannot be checked" };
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
  return { code: EXIT.OK, message: `serves ${short(served.commit)}, the head of ${served.branch}, with all of ${base} inside it` };
}

/* The record the send hook reads: origin → { commit, at }. */
export const ledgerPath = () => process.env.PREVIEW_CHECK_LEDGER || join(homedir(), ".claude", "preview-checks.json");
export function readLedger(path = ledgerPath()) {
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return {}; }
}
export function recordPass(origin, commit, now = Date.now(), path = ledgerPath()) {
  const ledger = readLedger(path);
  ledger[origin] = { commit, at: now };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(ledger, null, 1));
}

const gh = (path) => {
  const r = spawnSync("gh", ["api", path], { encoding: "utf8" });
  if (r.status !== 0) return { ok: false, error: (r.stderr || "gh failed").trim().split("\n")[0] };
  try { return { ok: true, body: JSON.parse(r.stdout) }; } catch { return { ok: false, error: "unparseable GitHub reply" }; }
};

async function main(args) {
  const get = (f) => { const i = args.indexOf(f); return i === -1 ? undefined : args[i + 1]; };
  const url = get("--url"), base = get("--base") ?? "main";
  const slug = get("--slug") ?? (url && stampedSlug(url));
  if (args.includes("--help") || !url || !slug) {
    console.error("Usage: node preview-check.mjs --url <preview url> [--slug <owner/repo>] [--base main]\nExit 0 send the link · 1 not the branch head · 2 base not inside it · 3 could not read.");
    process.exit(args.includes("--help") ? 0 : EXIT.UNREADABLE);
  }
  const origin = new URL(url).origin;
  let served = null;
  try {
    const res = await fetch(`${origin}/api/build`, { cache: "no-store" });
    if (res.ok) served = await res.json();
  } catch (e) {
    console.error(`could not reach ${origin}/api/build: ${e.message} (in a cloud session run with NODE_USE_ENV_PROXY=1)`);
    process.exit(EXIT.UNREADABLE);
  }
  const res = judgePreview({
    served,
    base,
    branchHead: (b) => { const r = gh(`repos/${slug}/commits/${encodeURIComponent(b)}`); return r.ok ? { ok: true, sha: r.body.sha } : r; },
    compare: (b, sha) => { const r = gh(`repos/${slug}/compare/${encodeURIComponent(b)}...${sha}`); return r.ok ? { ok: true, behind: r.body.behind_by } : r; },
  });
  if (res.code === EXIT.OK) recordPass(origin, served.commit);
  (res.code === EXIT.OK ? console.log : console.error)(`preview-check: ${origin}: ${res.message}`);
  process.exit(res.code);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) main(process.argv.slice(2));
