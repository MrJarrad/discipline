#!/usr/bin/env node
/* rule-conflict-sweep: lesson intake step 1 ("find the source", skill-authoring). A lister, not a gate: prints every markdown
   line in the plugin (and, with --vault, the vault's rulings, coordinator docs, CLAUDE.md, AGENTS.md, CONTEXT.md and every
   project brief) that could read as permitting a lesser or interim version: stopgap, interim, temporary patch, "name the
   gap", "for now", "quick fix", "until the real" (--loose adds workaround and fallback). The reader settles each match by
   editing the rule at its source. Always exits 0. Markdown only: code comments and parameter names are not rules.
   Usage: rule-conflict-sweep.mjs [--plugin <dir>] [--vault <dir>] [--loose] */
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const TERMS = {
  stopgap: /\bstop-?gaps?\b/i,
  interim: /\binterim\b/i,
  "temporary version": /\btemporary (?:patch|fix|version|build|solution)\b|\blabell?ed (?:as )?temporary\b|\bpatch now\b/i,
  "quick fix": /\bquick[- ]?fix(?:es)?\b|\bband-?aid\b|\bhotfix\b/i,
  "for now": /\bfor now\b|\bin the meantime\b|\buntil (?:then|the real)\b/i,
  "name the gap": /\b(?:name[ds]?|naming|state[ds]?|list(?:ed|ing)?|disclos(?:e|es|ed|ing)|flag(?:s|ged|ging)?|surfac(?:e|es|ed|ing)) (?:the |a |each |every )?(?:measurement )?gaps?\b|\b(?:the )?gaps? (?:is |are )?(?:named|flagged|surfaced|stated|listed|disclosed)\b/i,
};
/** Loose terms read as a permission only in some sentences; listed with --loose, never fail the run. */
export const LOOSE = {
  workaround: /\bwork-?arounds?\b/i,
  fallback: /\bfall-?backs?\b/i,
};
const SKIP_DIR = /(^|\/)(node_modules|\.git|archive|archives|evidence|references\/assets)(\/|$)/;
const SKIP_FILE = /(^|\/)(CHANGED\.txt|[^/]*\.test\.mjs|cases\.json|rule-conflict-sweep\.mjs)$|-archive-[^/]*$/;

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
      const lines = readFileSync(p, "utf8").split("\n");
      lines.forEach((raw, i) => {
        const text = raw.trim(), joined = `${text} ${(lines[i + 1] ?? "").trim()}`; // a phrase wrapped across two lines is one hit, at its first line
        for (const [term, re] of Object.entries(terms)) {
          const next = (lines[i + 1] ?? "").trim();
          if (re.test(text) || (re.test(joined) && !re.test(next))) hits.push({ file: `${label}${rel}`, line: i + 1, term, text });
        }
      });
    }
  }
  return hits;
}

function run() {
  const args = process.argv.slice(2);
  const get = (f) => { const i = args.indexOf(f); return i === -1 ? undefined : args[i + 1]; };
  const plugin = get("--plugin") ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const vault = get("--vault");
  const roots = [{ dir: plugin, label: "plugin:" }];
  if (vault) roots.push({ dir: vault, label: "vault:", only: [/^CLAUDE\.md$/, /^fleet\/rulings\/[^/]+$/, /^coordinator\/[^/]+\.md$/, /^(?:AGENTS|CONTEXT)\.md$/, /^projects\/[^/]+\/[^/]*brief\.md$/] });
  const hits = sweep(roots);
  if (args.includes("--loose")) for (const h of sweep(roots, LOOSE)) console.log(`loose    ${h.file}:${h.line} [${h.term}] ${h.text}`);
  for (const h of hits) console.log(`MATCH    ${h.file}:${h.line} [${h.term}] ${h.text.slice(0, 160)}`);
  console.log(`rule-conflict-sweep: ${hits.length} matches`);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
