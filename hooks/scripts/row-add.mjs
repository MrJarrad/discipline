#!/usr/bin/env node
/* row-add — add a row to a project's queue or backlog; the tool picks the
   number (backlog DISC-167). Nobody types a new number.

   Usage: node row-add.mjs --vault <root> --prefix PF --to backlog|queue \
            --text "<item or need>" [--raised YYYY-MM-DD]          (backlog)
            [--status open|"waiting on operator"|idea]  (backlog; an idea is added as `idea`)
            [--owner Agent|Mac|Operator]      (backlog, status open: who does it; written as the Item cell's trailing label)
            [--where "<w>"] [--why "<y>"] [--recommended "<r>"]    (queue)
            [--merge-into <ID>]  fold the text into that open row instead (dated; backlog Notes, queue Needed)
            --kind look|decision|go|info      every ask of the operator (a queue row, or a backlog row with --status "waiting on operator")
                             says what it asks; each kind is checked by its flags, never by the row's wording:
                               look      how something looks or behaves: --rulings '"<quote>" — <vault path>' (repeat per ruling), or
                                         --rulings none-found with --searched; and --link <https URL he opens to look>. The row prints both (DISC-367)
                               decision  a call between options: --searched on a queue row
                               go        a yes to start something: --go-for visitor-change|second-rollback|mac|destructive (merge and release are refused: the thread's), and
                                         --searched on a queue row. `release` is refused: the thread starts it (ruling 2026-10-15-release-follows-merge)
                               info      a fact, link, file or login only he has: --searched (the vault was searched first, DISC-272)
            [--searched "<what you searched>"] the grep of the project's queue, decisions and references and what it found (DISC-272, DISC-360)
            [--distinct]     add the row even though it resembles an open one
            [--offline]      skip the origin/main check (tests, no network)
   An open backlog row names its owner (DISC-336): the text ends `Agent.`, `Mac.` or `Operator.`, or --owner adds it, so
   the coordinator can rank it; an unlabelled one is refused. A `waiting on operator` row or an `idea` needs none (its status says who).
   A new row that resembles an open backlog row or unstruck queue row (shared
   content words) is refused, naming the rows, unless --merge-into or --distinct
   says which (DISC-189, decision 2026-10-18-orderly-backlogs).
   A queue row that names other rows of its own project (`ZZ-12`) is refused unless every
   named row is open and list-drift-check ran for this vault in the last 15 minutes
   (DISC-221, lesson 2026-10-31-s43 #1: closed rows were offered as "which next?").
   Prints the new ID (e.g. PF-682) on stdout. Exit 0 added · 1 refused (the
   reason is on stderr) · 2 usage error. Warnings (origin unreachable) go to
   stderr and do not fail the call.

   The number is one above every number used in the project's queue AND backlog,
   local and origin/main (lib/row-alloc.mjs). After the write the project's two
   files are re-read and the call fails if the new ID is not present exactly
   once across both.                                                         */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { addRow, parseBacklog, parseStatus } from "./list-drift-check.mjs";
import { discoverFiles, tableRows } from "./lib/queue-ids.mjs";
import { highestUsed, remoteTexts, withVaultLock } from "./lib/row-alloc.mjs";
import { DRIFT_STAMP_MINUTES, driftStampFresh, writeMarker } from "./lib/row-marker.mjs";
import { resolveVaultRoot } from "./lib/vault-root.mjs";

/* Write via a sibling temp file + rename so a reader never sees a truncated file. */
const writeAtomic = (path, text) => { const tmp = `${path}.${process.pid}.tmp`; writeFileSync(tmp, text); renameSync(tmp, path); };
const clean = (s) => String(s ?? "").replace(/\r?\n/g, " ").trim();

/* Append a queue row to the last line of the file's first table. */
export function addQueueRow(text, prefix, n, cells) {
  const lines = String(text).split("\n");
  const h = lines.findIndex((l) => /^\|\s*#\s*\|/.test(l));
  if (h === -1) return { ok: false, reason: "no `| # | … |` table in the queue to add the row to" };
  let at = h + 1;
  while (at + 1 < lines.length && lines[at + 1].startsWith("|")) at++;
  const width = lines[h].split("|").length - 2;
  const row = [`${prefix}-${n}`, ...cells].slice(0, width);
  while (row.length < width) row.push("");
  lines.splice(at + 1, 0, `| ${row.join(" | ")} |`);
  const nf = lines.findIndex((l) => /^\*\*Next free number: \d+/.test(l));
  if (nf !== -1) lines[nf] = lines[nf].replace(/Next free number: \d+[^*]*/, `Next free number: ${n + 1}`);
  return { ok: true, text: lines.join("\n") };
}

/* DISC-259: after a write, every file of the project carries a "Next free number" marker above the highest
   number used across both, so the add leaves no next-free-stale finding behind. */
export function raiseMarkers(vault, rels) {
  const texts = rels.map((r) => readFileSync(join(vault, r), "utf8"));
  const next = highestUsed(texts) + 1;
  rels.forEach((r, i) => {
    const m = /\*\*Next free number:\s*(\d+)/.exec(texts[i]);
    if (!m || parseInt(m[1], 10) >= next) return;
    writeAtomic(join(vault, r), texts[i].replace(/(\*\*Next free number:\s*)\d+/, `$1${next}`).replace(/(Next free number:[^\n]*\(highest used )\d+/, `$1${next - 1}`));
  });
}

/* Content words: lowercased runs of 4+ letters/digits, minus filler. */
const FILLER = new Set("with from that this then than into when what which have been also only just more some each them they their there should would could after before again about".split(" "));
const words = (s) => new Set((String(s).toLowerCase().match(/[a-z0-9]{4,}/g) || []).filter((w) => !FILLER.has(w)).map((w) => w.replace(/s$/, "")));

/* Open rows of the project (backlog open/waiting/in flight, unstruck queue rows): { id, item, file, cells, lineIndex }. */
function openRows(vault, owner) {
  const out = [];
  if (owner.backlog) for (const r of parseBacklog(readFileSync(join(vault, owner.backlog), "utf8"))) {
    const k = parseStatus(r.status)?.kind;
    if (!r.struck && r.section !== "done" && k !== "done" && k !== "moot") out.push({ id: r.id, item: r.cells[1] || "", file: owner.backlog, cells: r.cells, lineIndex: r.lineIndex });
  }
  if (owner.queue) for (const r of tableRows(readFileSync(join(vault, owner.queue), "utf8"))) {
    if (!r.struck) out.push({ id: r.id, item: r.cells[1] || "", file: owner.queue, cells: r.cells, lineIndex: r.lineIndex });
  }
  return out;
}

/* Open rows sharing at least 3 content words and 60% of the longer text's words
   (a distinct row that reuses a topic's words, "remove the footer typeface override
   …" beside "pick the footer typeface …", passes; #107 review). */
export function similarRows(text, rows) {
  const a = words(text);
  return rows.filter((r) => {
    const b = words(r.item);
    const shared = [...a].filter((w) => b.has(w)).length;
    return shared >= 3 && shared / Math.max(a.size, b.size) >= 0.6;
  });
}

/* Row IDs of this project named in a row's text, deduplicated, in order. */
export function citedIds(text, prefix) {
  return [...new Set(String(text).match(new RegExp(`\\b${prefix}-\\d+\\b`, "g")) || [])];
}

/* What an ask of the operator is, declared with --kind. Each kind's needs are flags, checked by name. */
export const KINDS = ["look", "decision", "go", "info"];
/* What a go is for. `release` and `merge` are listed so they can be refused with the rule's reason; the rest are the gos left with him
   (routing OPERATOR-REPLIES § What needs Jarrad, the one list). */
export const GO_FOR = ["merge", "release", "visitor-change", "second-rollback", "mac", "destructive"];
const KIND_REFUSAL = "an ask of the operator names what it asks: --kind look|decision|go|info (look: how something looks or behaves, needs --rulings and --link; " +
  "decision: a call between options; go: a yes to start something, needs --go-for; info: a fact, link, file or login only he has)";
const RELEASE_REFUSAL = "a release of main changes already merged under the merge condition is started by the thread without asking, and he hears the outcome after in one line " +
  "(ruling 2026-10-15-release-follows-merge). What stays his has its own flag: a change to what production visitors may see (SITE_MODE holding -> live, a new public route, " +
  "removing the holding page) is --go-for visitor-change; a release whose promote checks failed and auto-rolled back twice is --go-for second-rollback; a look or behaviour " +
  "change is reviewed on preview before promote, so it is --kind look with the preview link";
const MERGE_REFUSAL = "a reviewed merge is the thread's: product code and plugin work merge on the reviewer's merge: yes with gates green, and plugin " +
  "releases ship on the daily release train with no go (his card, 14 Dec 2026; routing OPERATOR-REPLIES § What needs Jarrad). What stays his has its own " +
  "flag: a change visitors would see or do is --go-for visitor-change, a look is --kind look with the preview link, a destructive step is --go-for destructive";
const SEARCH_REFUSAL = "needs --searched \"<what you grepped in the project's queue, decisions and references, and what it found>\" (at least 3 words, 15 characters): " +
  "an answered call is relayed as built, never re-asked, and a link or file the vault holds is used, never asked for (DISC-272, DISC-360)";
const RULINGS_REFUSAL = "a look ask quotes the rulings the feature already has: read them first (docs/site card in the product repo, else grep the vault's decisions and answered queue rows) " +
  "and pass --rulings '\"<quote>\" — <vault path>' (repeat per ruling), or --rulings none-found --searched \"<card + grep done>\". Code is never evidence of what was approved (DISC-367)";
/* `"<quote>" — <path>`: a quote of at least a few words, then a vault or repo path. */
const RULING = /^["“].{8,}["”]\s*[—–-]+\s*\S*(?:\/|\.md)\S*$/;
const LINK = /^https:\/\/[^\s|]+$/;
const thin = (s) => { const t = clean(s); return t.length < 15 || t.split(/\s+/).length < 3; };
const noneFound = (list) => list.length === 1 && list[0] === "none-found";

/* The reason an ask is refused, or null. Reads flags only. */
function askProblem({ kind, to, rulings, searched, link, goFor }) {
  if (!KINDS.includes(kind)) return KIND_REFUSAL;
  if (kind === "look") {
    if (!rulings.length) return `--kind look: ${RULINGS_REFUSAL}`;
    if (noneFound(rulings)) { if (thin(searched)) return `--kind look: --rulings none-found ${SEARCH_REFUSAL}`; }
    else {
      const bad = rulings.find((r) => !RULING.test(r));
      if (bad) return `--kind look: ruling ${JSON.stringify(bad)} is not \`"<quote>" — <vault path>\`: quote the operator's words and name the file they are in`;
    }
    if (!LINK.test(clean(link))) return "--kind look: needs --link <the https URL he opens to look> (a preview page, a Figma frame): a look ask with nothing to look at is not ready to raise";
    return null;
  }
  if (kind === "go") {
    if (!GO_FOR.includes(goFor)) return `--kind go: needs --go-for ${GO_FOR.join("|")} (a go that is none of these is a call between options: --kind decision)`;
    if (goFor === "release") return `--kind go --go-for release: ${RELEASE_REFUSAL}`;
    if (goFor === "merge") return `--kind go --go-for merge: ${MERGE_REFUSAL}`;
  }
  if ((to === "queue" || kind === "info") && thin(searched)) return `--kind ${kind}: ${SEARCH_REFUSAL}`;
  return null;
}

const OWNERS = ["Agent", "Mac", "Operator"];
const OWNER_END = /\b(Agent|Mac|Operator)\.?\s*$/;

export function rowAdd({ vault, prefix, to, text, raised, where, why, recommended, offline, status, mergeInto, distinct, searched, owner, rulings, kind, link, goFor }) {
  const warnings = [];
  const fail = (reason) => ({ ok: false, reason, warnings });
  if (!/^[A-Z]{2,4}$/.test(String(prefix || ""))) return fail(`--prefix must be a project prefix like PF, got "${prefix ?? ""}"`);
  if (to !== "queue" && to !== "backlog") return fail("--to must be queue or backlog");
  if (!clean(text)) return fail("--text is required");
  if (status !== undefined && (to !== "backlog" || !["open", "waiting on operator", "idea"].includes(status))) return fail("--status applies to a backlog row and is `open`, `waiting on operator` or `idea` (an idea is `idea`; it becomes `open` only on the operator's go)");
  // An ask of the operator (a queue row, a `waiting on operator` backlog row) declares its kind; a fold-in joins a row that already did.
  const ask = !mergeInto && (to === "queue" || status === "waiting on operator");
  if (!ask && [kind, link, goFor].some((v) => v !== undefined)) return fail("--kind, --link and --go-for apply to an ask of the operator: a new queue row, or a backlog row with --status \"waiting on operator\"");
  if (ask) {
    const list = (rulings || []).map(clean).filter(Boolean);
    const problem = askProblem({ kind, to, rulings: list, searched, link, goFor });
    if (problem) return fail(problem);
    if (kind !== "look" && (list.length || link !== undefined)) return fail(`--rulings and --link belong to --kind look, not --kind ${kind}`);
    if (kind !== "go" && goFor !== undefined) return fail(`--go-for belongs to --kind go, not --kind ${kind}`);
    if (kind === "look") {
      // The row prints what was checked and where he looks.
      text = `${clean(text)} ${noneFound(list) ? `Rulings: none found — searched: ${clean(searched)}` : `Rulings: ${list.join(" ; ")}`}`;
      if (to === "queue") where = clean(where).includes(clean(link)) ? clean(where) : `${clean(where)} ${clean(link)}`.trim();
      else text = `${text} Link: ${clean(link)}`;
    } else if (to === "queue") {
      why = `${clean(why)} Searched: ${clean(searched)}`.trim(); // the Why cell, so the row-similarity check reads only the ask
    }
  }
  if (/\|/.test(clean(text) + clean(where) + clean(why) + clean(recommended))) return fail("cell text must not contain | (it would split the row)");
  // DISC-336: an open backlog row names its owner so the ranker can class it; a merge folds into an existing row and needs none.
  if (owner !== undefined && !OWNERS.includes(owner)) return fail(`--owner is Agent, Mac or Operator, not "${owner}"`);
  if (to === "backlog" && !mergeInto && (status || "open") === "open") {
    if (owner && !OWNER_END.test(clean(text))) text = `${clean(text).replace(/[\s.]+$/, "")}. ${owner}.`;
    else if (!OWNER_END.test(clean(text))) return fail("unlabelled backlog row refused — end the text with `Agent.`, `Mac.` or `Operator.`, or pass --owner Agent|Mac|Operator, so the coordinator can rank it (an `idea` or a `waiting on operator` row needs none)");
  }
  return withVaultLock(vault, () => {
    // Resolved inside the lock: a concurrent writer's file is never read half-written.
    const owner = discoverFiles(vault).byPrefix.get(prefix);
    if (!owner) return fail(`no project queue declares prefix ${prefix} (frontmatter \`prefix:\` in projects/<p>/<p>-queue.md)`);
    const rels = [owner.queue, owner.backlog].filter(Boolean);
    const open = openRows(vault, owner);
    if (mergeInto) {
      const row = open.find((r) => r.id === mergeInto);
      if (!row) return fail(`${mergeInto} is not an open row of ${prefix} (merge into an open backlog row or unstruck queue row)`);
      const path = join(vault, row.file);
      const lines = readFileSync(path, "utf8").split("\n");
      const c = row.cells.slice();
      const note = `${clean(raised) || new Date().toISOString().slice(0, 10)}: ${clean(text)}`;
      // Backlog: the Notes (last) cell. Queue: the Needed cell, never Recommended (#107 review).
      const at = row.file === owner.queue ? 1 : c.length - 1;
      c[at] = c[at] ? `${c[at]} · ${note}` : note;
      lines[row.lineIndex] = `| ${c.join(" | ")} |`;
      writeAtomic(path, lines.join("\n"));
      return { ok: true, id: row.id, file: row.file, files: rels, merged: true, warnings };
    }
    if (to === "queue") {
      const cited = citedIds([text, where, why, recommended].map(clean).join(" "), prefix);
      const shut = cited.filter((id) => !open.some((r) => r.id === id));
      if (shut.length) return fail(`cites ${shut.join(", ")}, not an open row of ${prefix} (struck, done, moot or absent): check it against merged work before asking`);
      if (cited.length && !driftStampFresh(vault)) return fail(`cites ${cited.join(", ")}: run \`node <plugin>/hooks/scripts/list-drift-check.mjs --vault <vault> --repo <paths>\` first (no run in the last ${DRIFT_STAMP_MINUTES} minutes; ruling lists-never-stale)`);
    }
    const like = distinct ? [] : similarRows(clean(text), open);
    if (like.length) {
      const named = like.map((r) => `${r.id} ("${r.item.slice(0, 60)}")`).join(", ");
      return { ...fail(`resembles open row ${named}: rerun with --merge-into ${like[0].id} to fold it in, or --distinct to add a new row`), similar: like.map((r) => r.id) };
    }
    const target = owner[to];
    if (!target) return fail(`${prefix} has no ${to} file`);
    const local = rels.map((r) => readFileSync(join(vault, r), "utf8"));
    const remote = offline ? { texts: [], warnings: ["--offline: origin/main not checked"] } : remoteTexts(vault, rels);
    warnings.push(...remote.warnings);
    const floor = highestUsed([...local, ...remote.texts]);
    const path = join(vault, target);
    const before = readFileSync(path, "utf8");
    let edit;
    if (to === "backlog") {
      edit = addRow(before, clean(text), clean(raised) || new Date().toISOString().slice(0, 10), { floor, status: status || "open" });
    } else {
      edit = addQueueRow(before, prefix, floor + 1, [clean(text), clean(where), clean(why), clean(recommended)]);
      if (edit.ok) edit.id = `${prefix}-${floor + 1}`;
    }
    if (!edit.ok) return fail(edit.reason);
    writeAtomic(path, edit.text);
    // Verify: the new ID is present exactly once across the project's two files.
    const seen = rels.flatMap((r) => tableRows(readFileSync(join(vault, r), "utf8"))).filter((r) => r.id === edit.id).length;
    if (seen !== 1) {
      writeAtomic(path, before);
      return fail(`${edit.id} would appear ${seen} times across ${rels.join(" and ")}; the write was rolled back`);
    }
    raiseMarkers(vault, rels);
    return { ok: true, id: edit.id, file: target, files: rels, warnings };
  });
}

function main() {
  const argv = process.argv.slice(2);
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) { console.error(`row-add: unexpected argument "${argv[i]}"`); process.exit(2); }
    const k = argv[i].slice(2);
    if (k === "rulings") (a.rulings ||= []).push(argv[++i] ?? "");
    else a[k] = k === "offline" || k === "distinct" ? true : argv[++i];
  }
  if (!a.vault || !a.prefix || !a.to || !a.text) {
    console.error("usage: row-add --vault <root> --prefix PF --to backlog|queue --text \"…\" [--raised d] [--status \"waiting on operator\"] [--kind look|decision|go|info] [--where w --why y --recommended r] [--merge-into ID | --distinct] [--searched \"…\"] [--rulings \"…\"] [--link https://…] [--go-for …] [--offline]");
    process.exit(2);
  }
  const res = rowAdd({ vault: resolveVaultRoot(a.vault), prefix: a.prefix, to: a.to, text: a.text, raised: a.raised, where: a.where, why: a.why, recommended: a.recommended, status: a.status, offline: Boolean(a.offline), mergeInto: a["merge-into"], distinct: Boolean(a.distinct), searched: a.searched, owner: a.owner, rulings: a.rulings, kind: a.kind, link: a.link, goFor: a["go-for"] });
  for (const w of res.warnings || []) console.error(`row-add: warning — ${w}`);
  if (!res.ok) { console.error(`row-add: refused — ${res.reason}`); process.exit(1); }
  // s76 L3: the next-free marker is raised in both list files; a commit stages both.
  console.error(`row-add: stage ${res.files.join(" ")}`);
  // DISC-179(1): tell the Stop hook a new ask was raised this turn.
  if (res.merged) { console.log(res.id); return; }
  try { writeMarker(resolveVaultRoot(a.vault), { prefix: a.prefix, id: res.id, to: a.to }); } catch { /* the marker is a nudge, never a failure */ }
  console.log(res.id);
}

if (process.argv[1] && process.argv[1].endsWith("row-add.mjs")) main();
