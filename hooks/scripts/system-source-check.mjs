#!/usr/bin/env node
/* system-source-check — DISC-518. Lists the native or hand-built UI in a repo's markup that its design system (a components.json)
   already ships, with the component to use: what is already in place, which the edit-time
   system-source-gate never saw. Rules: lib/system-source-lib.mjs.
   Usage: node system-source-check.mjs --repo <path> [--json]   exit 0 clean, 1 findings, 3 no components.json in the repo. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HOW, MARKUP, SKIP, advice, fileFindings, systemOf } from "./lib/system-source-lib.mjs";

/* Every markup file under the repo, skipping build output, dependencies and tests. */
export function markupFiles(root, dir = root, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP.test(`${p.slice(root.length)}/`) && !e.name.startsWith(".")) markupFiles(root, p, out); }
    else if (MARKUP.test(e.name) && !SKIP.test(p.slice(root.length))) out.push(p);
  }
  return out;
}

export function checkRepo(root) {
  root = resolve(root);
  if (!existsSync(join(root, "components.json"))) return null;
  const sys = systemOf(join(root, "components.json"));
  return markupFiles(root).flatMap((f) => fileFindings(f, readFileSync(f, "utf8"), sys));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const repo = args[args.indexOf("--repo") + 1];
  if (!args.includes("--repo") || !repo) { console.error("usage: system-source-check.mjs --repo <path> [--json]"); process.exit(2); }
  let findings;
  try { findings = checkRepo(repo); } catch (e) { console.error(`system-source-check: ${e.message}`); process.exit(3); }
  if (findings === null) { console.error(`system-source-check: no components.json at ${repo}: no design system to hold the UI to`); process.exit(3); }
  if (args.includes("--json")) console.log(JSON.stringify({ findings }, null, 1));
  else if (!findings.length) console.log("system-source-check: all UI comes from the design system.");
  else { console.log(`system-source-check: ${findings.length} piece(s) of UI the design system already ships:`); for (const f of findings) console.log(`  ${advice(f)}`); console.log(HOW); }
  process.exit(findings.length ? 1 : 0);
}
