#!/usr/bin/env node
/* rule-conflict-sweep — Lesson intake step 1 ("find the source", skill-authoring; operator 2 Dec 2026: "finding the source
   and ensuring there's no ambiguity or potential conflicts"). Lists every line in the plugin (and the vault's rulings,
   coordinator docs, CLAUDE.md and briefs, with --vault) that could read as permitting a lesser or interim version:
   stopgap, interim, temporary patch, workaround, fallback, "for now", "quick fix", "until the real". A hit is either a
   conflict to settle in the same commit or a description of existing state, recorded once in meta/rule-sweep-allow.json
   with its reason. Exit 1 when a hit is neither. Markdown only: code comments and parameter names are not rules. Usage: rule-conflict-sweep.mjs [--plugin <dir>] [--vault <dir>] [--list] [--loose] */
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const TERMS = {
  stopgap: /\bstop-?gaps?\b/i,
  interim: /\binterim\b/i,
  "temporary version": /\btemporary (?:patch|fix|version|build|solution)\b|\blabell?ed (?:as )?temporary\b|\bpatch now\b/i,
  "quick fix": /\bquick[- ]?fix(?:es)?\b|\bband-?aid\b|\bhotfix\b/i,
  "for now": /\bfor now\b|\bin the meantime\b|\buntil (?:then|the real)\b/i,
};
/** Loose terms read as a permission only in some sentences; listed with --loose, never fail the run. */
export const LOOSE = {
  workaround: /\bwork-?arounds?\b/i,
  fallback: /\bfall-?backs?\b/i,
};
const SKIP_DIR = /(^|\/)(node_modules|\.git|archive|archives|evidence|references\/assets)(\/|$)/;
const SKIP_FILE = /(^|\/)(CHANGED\.txt|[^/]*\.test\.mjs|cases\.json|rule-sweep-allow\.json|rule-conflict-sweep\.mjs)$|-archive-[^/]*$/;

function* walk(dir, root) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n), rel = relative(root, p);
    if (SKIP_DIR.test(rel)) continue;
    const st = lstatSync(p);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) yield* walk(p, root);
    else if (/\.md$/.test(n) && !SKIP_FILE.test(rel)) yield [p, rel];
  }
}

/** Every hit as { file, line, term, text } across the given roots ({ dir, label, only? } where only is a list of path patterns). */
export function sweep(roots, terms = TERMS) {
  const hits = [];
  for (const { dir, label, only } of roots) {
    for (const [p, rel] of walk(dir, dir)) {
      if (only && !only.some((o) => o.test(rel))) continue;
      readFileSync(p, "utf8").split("\n").forEach((text, i) => {
        for (const [term, re] of Object.entries(terms)) if (re.test(text)) hits.push({ file: `${label}${rel}`, line: i + 1, term, text: text.trim().slice(0, 160) });
      });
    }
  }
  return hits;
}

/** Splits hits into allowed (a recorded state description) and open (to settle now). */
export function classify(hits, allow) {
  const open = [], allowed = [];
  for (const h of hits) (allow.some((a) => h.file.startsWith(a.path) && (a.term === "*" || a.term === h.term)) ? allowed : open).push(h);
  return { open, allowed };
}

function run() {
  const args = process.argv.slice(2);
  const get = (f) => { const i = args.indexOf(f); return i === -1 ? undefined : args[i + 1]; };
  const plugin = get("--plugin") ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const vault = get("--vault");
  const roots = [{ dir: plugin, label: "plugin:" }];
  if (vault) roots.push({ dir: vault, label: "vault:", only: [/^CLAUDE\.md$/, /^fleet\/rulings\/[^/]+$/, /^coordinator\/[^/]+\.md$/, /^projects\/(?:jhd-)?discipline\/[^/]*brief\.md$/] });
  const allowPath = join(plugin, "meta", "rule-sweep-allow.json");
  const allow = existsSync(allowPath) ? JSON.parse(readFileSync(allowPath, "utf8")).allow : [];
  const { open, allowed } = classify(sweep(roots), allow);
  if (args.includes("--loose")) for (const h of sweep(roots, LOOSE)) console.log(`loose    ${h.file}:${h.line} [${h.term}] ${h.text}`);
  if (args.includes("--list")) for (const h of allowed) console.log(`allowed  ${h.file}:${h.line} [${h.term}]`);
  for (const h of open) console.log(`SETTLE   ${h.file}:${h.line} [${h.term}] ${h.text}`);
  console.log(`rule-conflict-sweep: ${open.length} to settle, ${allowed.length} recorded as state descriptions`);
  process.exit(open.length ? 1 : 0);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
