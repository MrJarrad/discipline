#!/usr/bin/env node
/* rule-conflict-sweep — Lesson intake step 1 ("find the source", skill-authoring; operator 2 Dec 2026: "finding the source
   and ensuring there's no ambiguity or potential conflicts"). Lists every line in the plugin (and the vault's rulings,
   coordinator docs, CLAUDE.md, AGENTS.md, CONTEXT.md, every project brief, with --vault) that could read as permitting a lesser or interim version:
   stopgap, interim, temporary patch, "name the gap", "for now", "quick fix", "until the real" (--loose adds workaround and
   fallback, listed only). A hit is either a conflict to settle in the same commit or a description of existing state,
   recorded in meta/rule-sweep-allow.json against its one exact line (file, the whole line, reason): an edit to the line, an appended clause included, is a new hit. Exit 1 when a hit is
   neither, or when an entry pins a line that no longer exists. Markdown only: code comments and parameter names are not rules. Usage: rule-conflict-sweep.mjs [--plugin <dir>] [--vault <dir>] [--list] [--loose] */
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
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

/** An allowlist entry excuses one line: exactly its file, its term ("*" for any) and `match`, the whole trimmed line. */
const excuses = (a, h) => h.file === a.path && (a.term === "*" || a.term === h.term) && h.text === a.match;

/** Splits hits into allowed (a recorded state description) and open (to settle now). */
export function classify(hits, allow) {
  const open = [], allowed = [];
  for (const h of hits) (allow.some((a) => excuses(a, h)) ? allowed : open).push(h);
  return { open, allowed };
}

/** Entries under the given labels that excuse no hit: the line they pinned was edited or removed, so the entry no longer says anything true. */
export function stale(hits, allow, labels) {
  return allow.filter((a) => labels.some((l) => a.path.startsWith(l)) && !hits.some((h) => excuses(a, h)));
}

function run() {
  const args = process.argv.slice(2);
  const get = (f) => { const i = args.indexOf(f); return i === -1 ? undefined : args[i + 1]; };
  const plugin = get("--plugin") ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const vault = get("--vault");
  const roots = [{ dir: plugin, label: "plugin:" }];
  if (vault) roots.push({ dir: vault, label: "vault:", only: [/^CLAUDE\.md$/, /^fleet\/rulings\/[^/]+$/, /^coordinator\/[^/]+\.md$/, /^(?:AGENTS|CONTEXT)\.md$/, /^projects\/[^/]+\/[^/]*brief\.md$/] });
  const allowPath = join(plugin, "meta", "rule-sweep-allow.json");
  const allow = existsSync(allowPath) ? JSON.parse(readFileSync(allowPath, "utf8")).allow : [];
  const hits = sweep(roots);
  const { open, allowed } = classify(hits, allow);
  const dead = stale(hits, allow, roots.map((r) => r.label));
  if (args.includes("--loose")) for (const h of sweep(roots, LOOSE)) console.log(`loose    ${h.file}:${h.line} [${h.term}] ${h.text}`);
  if (args.includes("--list")) for (const h of allowed) console.log(`allowed  ${h.file}:${h.line} [${h.term}]`);
  for (const h of open) console.log(`SETTLE   ${h.file}:${h.line} [${h.term}] ${h.text.slice(0, 160)}`);
  for (const a of dead) console.log(`STALE    ${a.path} pins "${a.match.slice(0, 80)}", which no line carries now: remove or re-pin it`);
  console.log(`rule-conflict-sweep: ${open.length} to settle, ${dead.length} stale, ${allowed.length} recorded as state descriptions`);
  process.exit(open.length || dead.length ? 1 : 0);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
