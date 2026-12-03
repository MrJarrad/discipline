#!/usr/bin/env node
/* repo-clean-check — what a change would leave in a repo that does not belong there.
   Run at merge (merge-after-review refuses on a finding) and by a reviewer; `--tree` lists
   what is already there, for a cleanup job.

     node repo-clean-check.mjs --repo <clone> [--base <ref>] [--head <ref>]   the change: merge-base(base, head)..head
     node repo-clean-check.mjs --repo <clone> --tree [--head <ref>]           the whole tree at head

   base defaults to origin/main, head to HEAD. Prints one JSON line
     {"repoClean":{"head":"<sha>","mode":"change|tree","findings":[{"rule","path","why"}],"ok":bool}}
   and exits 0 clean, 1 on a finding, 2 on a usage or git error.

   Rules (the vault, known by `fleet/rulings/`, is where evidence lives, so only root-probe runs there):
     evidence           a path under evidence/, captures/, audit-captures/, screenshots/, test-results/ or playwright-report/
                        (a shipped asset under public/, assets/, static/ or fixtures/ is not evidence, whatever its folder is called)
     large-binary       an image, video, archive or trace over 1 MB outside public/, assets/, static/ or fixtures/
     root-probe         a throwaway script at the repo root: _name.mjs, scratch-*, tmp-*, probe-*, debug-*
     handover           a HANDOVER*.md: handovers are vault notes
     boilerplate-readme the root README is still the framework's starter text
     test-only-module   a module under components/, lib/, utils/ or ui/ that nothing but its own tests imports
                        and no build file names by path

   A repo answers a finding it means to keep in `.repo-clean.json` at its root:
     {"allow":{"<rule>":["<glob>", ...]}}     `*` stays in one segment, `**` crosses them.
   The same file's `keepBranches` globs are read by branch-retire.mjs (long-lived branches it never retires). */
import { spawnSync } from "node:child_process";

export const EVIDENCE_DIRS = ["evidence", "captures", "audit-captures", "screenshots", "test-results", "playwright-report"];
export const ASSET_DIRS = ["public", "assets", "static", "fixtures"];
const MODULE_DIRS = ["components", "lib", "utils", "ui"];
const BINARY = /\.(png|jpe?g|webp|gif|avif|mp4|webm|mov|zip|gz|har|pdf|trace)$/i;
const SOURCE = /\.(tsx?|jsx?|mjs|cjs)$/;
const TESTISH = /(\.(test|spec|stories)\.[a-z]+$)|(\.d\.ts$)|(^|\/)(__tests__|__mocks__|fixtures|tests?|e2e)\//;
const STARTER = [/bootstrapped with \[`create-next-app`\]/, /This template provides a minimal setup to get React working in Vite/, /bootstrapped with \[Create React App\]/];
const LARGE = 1024 * 1024;

const globRe = (g) => new RegExp("^" + g.split("**").map((p) => p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")).join(".*") + "$");
const segs = (p) => p.split("/").slice(0, -1);
const base = (p) => p.split("/").pop();

/* The rules a path alone answers, for a caller with a PR's file list and no clone (merge-review-gate).
   files: [{path, grew}] (grew: the change adds lines to it); allow: the repo's `.repo-clean.json` allow map. */
export function pathFindings(files, { vault = false, allow = {} } = {}) {
  const out = [];
  const add = (rule, path, why) => { if (!(allow[rule] || []).some((g) => globRe(g).test(path))) out.push({ rule, path, why }); };
  for (const { path: p, grew = true } of files) {
    const dirs = segs(p);
    if (dirs.length === 0 && (/^_.*\.(mjs|cjs|js|ts|py|sh)$/.test(p) || /^(scratch|tmp|probe|debug)[-_.]/i.test(p))) add("root-probe", p, "a throwaway script at the repo root; delete it or move it under scripts/ with a real name");
    if (vault) continue;
    const evAt = dirs.findIndex((d) => EVIDENCE_DIRS.includes(d)), assetAt = dirs.findIndex((d) => ASSET_DIRS.includes(d));
    const ev = evAt >= 0 && !(assetAt >= 0 && assetAt < evAt) && dirs[evAt]; // an asset folder outside the evidence-named one makes it a shipped asset
    if (ev) add("evidence", p, `${ev}/ is evidence; it is filed in the vault, never in a product repo`);
    if (/^HANDOVER.*\.md$/i.test(base(p)) && grew) add("handover", p, "a handover is a vault note; file it with vault-write and remove this one");
  }
  return out;
}

export function check({ repo, head = "HEAD", baseRef = "origin/main", tree = false }) {
  const git = (...a) => {
    const r = spawnSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    if (r.status !== 0) throw new Error(`git ${a[0]} failed: ${(r.stderr || r.error?.message || "").trim().split("\n")[0]}`);
    return r.stdout;
  };
  const show = (p) => { const r = spawnSync("git", ["-C", repo, "show", `${head}:${p}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }); return r.status === 0 ? r.stdout : null; };
  const sha = git("rev-parse", head).trim();
  const size = new Map(), all = [];
  for (const l of git("ls-tree", "-r", "-l", "-z", head).split("\0")) {
    const m = l.match(/^\d+ blob [0-9a-f]+\s+(\d+)\t(.*)$/s);
    if (m) { size.set(m[2], Number(m[1])); all.push(m[2]); }
  }
  let touched = all, grew = new Set(all);
  if (!tree) {
    const mb = git("merge-base", baseRef, head).trim();
    touched = []; grew = new Set();
    for (const l of git("diff", "--no-renames", "--numstat", "--diff-filter=AM", "-z", mb, head).split("\0")) {
      const m = l.match(/^(\S+)\t\S+\t(.*)$/s);
      if (!m || !size.has(m[2])) continue;
      touched.push(m[2]);
      if (m[1] !== "0") grew.add(m[2]);
    }
  }
  const vault = all.some((p) => p.startsWith("fleet/rulings/"));
  let allow = {};
  try { allow = JSON.parse(show(".repo-clean.json") || "{}").allow || {}; } catch { throw new Error(".repo-clean.json is not valid JSON"); }
  const findings = pathFindings(touched.map((p) => ({ path: p, grew: grew.has(p) })), { vault, allow });
  const add = (rule, path, why) => { if (!(allow[rule] || []).some((g) => globRe(g).test(path))) findings.push({ rule, path, why }); };

  const imports = (p) => {
    const stem = base(p).replace(/\.[a-z]+$/, ""), name = stem === "index" ? segs(p).pop() : stem;
    const pat = `(from|import|require)[^'"\`]*['"\`][^'"\`]*/?${name.replace(/[.+?^${}()|[\]\\]/g, "\\$&")}(\\.[a-z]+)?['"\`]`;
    const r = spawnSync("git", ["-C", repo, "grep", "-l", "-E", pat, head, "--", "*.ts", "*.tsx", "*.js", "*.jsx", "*.mjs", "*.cjs", "*.mdx", "*.astro", "*.vue", "*.svelte"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const users = (out) => (out || "").split("\n").filter(Boolean).map((l) => l.slice(l.indexOf(":") + 1)).filter((f) => f !== p && !TESTISH.test(f));
    if (users(r.stdout).length) return users(r.stdout);
    // A build entry point is named by path, never imported: `entryPoints: ["src/ui/main.ts"]`, a package.json field, a script tag.
    const tail = p.split("/").slice(-2).join("/");
    const named = spawnSync("git", ["-C", repo, "grep", "-l", "-F", tail, head, "--", "*.mjs", "*.cjs", "*.js", "*.ts", "*.json", "*.html", "*.toml", "*.yml", "*.yaml"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    return users(named.stdout);
  };

  if (!vault) for (const p of touched) {
    const dirs = segs(p);
    if (BINARY.test(p) && size.get(p) > LARGE && !dirs.some((d) => [...ASSET_DIRS, ...EVIDENCE_DIRS].includes(d))) add("large-binary", p, `${(size.get(p) / LARGE).toFixed(1)} MB outside ${ASSET_DIRS.join("/, ")}/; a shipped asset moves there, anything else goes to the vault`);
    if (dirs.some((d) => MODULE_DIRS.includes(d)) && SOURCE.test(p) && !TESTISH.test(p) && imports(p).length === 0) add("test-only-module", p, "nothing but its own tests imports it; wire it in or delete it with its tests");
  }
  if (!vault && (tree || touched.length)) {
    const readme = all.find((p) => /^readme\.md$/i.test(p));
    const text = readme && show(readme);
    if (text && STARTER.some((r) => r.test(text))) add("boilerplate-readme", readme, "still the framework's starter text; say what this repo is, how to run it and how it ships");
  }
  return { head: sha, mode: tree ? "tree" : "change", findings, ok: findings.length === 0 };
}

if (process.argv[1] && process.argv[1].endsWith("repo-clean-check.mjs")) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
  if (!arg("--repo")) { console.error("usage: node repo-clean-check.mjs --repo <clone> [--base <ref>] [--head <ref>] [--tree]"); process.exit(2); }
  try {
    const r = check({ repo: arg("--repo"), head: arg("--head"), baseRef: arg("--base"), tree: process.argv.includes("--tree") });
    console.log(JSON.stringify({ repoClean: r }));
    for (const f of r.findings) console.error(`repo-clean: ${f.rule}: ${f.path} — ${f.why}`);
    process.exit(r.ok ? 0 : 1);
  } catch (e) { console.error(`repo-clean-check: ${e.message}`); process.exit(2); }
}
