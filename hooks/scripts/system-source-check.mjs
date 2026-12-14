#!/usr/bin/env node
/* system-source-check — DISC-519. A repo's UI against its design system (each components.json in it, a monorepo's included):
   the native controls the system ships a component for (a recorded install: only what was added over what the registry wrote),
   and every UI file's `system:` record, true or not or missing. What is
   already in place, which the edit-time system-source-gate and the commit gate never saw. Rules: lib/system-source-lib.mjs.
   Usage: node system-source-check.mjs --repo <path> [--json]
   exit 0 clean, 1 native controls or a false record, 3 no components.json in the repo. Files with no record are listed and
   counted but do not fail the run: they predate the rule, and each gets one when it is next made or rebuilt. */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HOW, MARKUP, SKIP, advice, fileFindings, header, headerProblem, installEntry, isUi, judged, systemOf } from "./lib/system-source-lib.mjs";

/* Every markup file under the repo, skipping build output, dependencies and tests. */
export function markupFiles(root, dir = root, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP.test(`${p.slice(root.length)}/`) && !e.name.startsWith(".")) markupFiles(root, p, out); }
    else if (MARKUP.test(e.name) && !SKIP.test(p.slice(root.length))) out.push(p);
  }
  return out;
}

/* { findings, records, unrecorded } for the repo, or null when no file in it sits under a components.json. */
export function checkRepo(root) {
  root = resolve(root);
  const cache = new Map();
  const sysFor = (f) => { const d = f.slice(0, f.lastIndexOf("/")); if (!cache.has(d)) cache.set(d, systemOf(f)); return cache.get(d); };
  let any = false;
  const findings = [], records = [], unrecorded = [];
  for (const f of markupFiles(root)) {
    const sys = sysFor(f);
    if (!sys) continue;
    any = true;
    const text = readFileSync(f, "utf8");
    const rel = judged(f, text, sys);
    if (rel === null) continue;
    findings.push(...fileFindings(f, text, sys));
    if (!isUi(f, text) || (installEntry(f, sys) && !header(text)?.installed)) continue; // a recorded install needs no record
    if (!header(text)) { unrecorded.push(rel); continue; }
    const p = headerProblem(text, sys, true, { file: f });
    if (p) records.push({ file: rel, problem: p });
  }
  return any ? { findings, records, unrecorded } : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const repo = args[args.indexOf("--repo") + 1];
  if (!args.includes("--repo") || !repo) { console.error("usage: system-source-check.mjs --repo <path> [--json]"); process.exit(2); }
  let r;
  try { r = checkRepo(repo); } catch (e) { console.error(`system-source-check: ${e.message}`); process.exit(3); }
  if (r === null) { console.error(`system-source-check: no components.json in ${repo}: no design system to hold the UI to`); process.exit(3); }
  const bad = r.findings.length + r.records.length;
  if (args.includes("--json")) console.log(JSON.stringify(r, null, 1));
  else {
    if (r.findings.length) { console.log(`system-source-check: ${r.findings.length} native control(s) the design system ships a component for:`); for (const f of r.findings) console.log(`  ${advice(f)}`); }
    if (r.records.length) { console.log(`system-source-check: ${r.records.length} UI file(s) whose record is not true:`); for (const f of r.records) console.log(`  ${f.file} ${f.problem}`); }
    if (r.unrecorded.length) console.log(`system-source-check: ${r.unrecorded.length} UI file(s) with no \`system:\` record yet (not a failure; each gets one when next made or rebuilt):\n  ${r.unrecorded.join("\n  ")}`);
    if (bad) console.log(HOW);
    else console.log("system-source-check: no native controls, and every record is true.");
  }
  process.exit(bad ? 1 : 0);
}
