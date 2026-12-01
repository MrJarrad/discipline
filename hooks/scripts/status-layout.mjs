#!/usr/bin/env node
/* status-layout — DISC-310 (operator s82: "the doc needs be consistent, easy to maintain and scan"; "yes" to the layout). Turns the vault's queue,
   backlog, Up next and go-live files plus a read of the Status doc (real Claude Docs xml, lib/status-doc.mjs) into the EDIT OPS that make the
   doc exactly this layout, so nothing is hand-edited:
     # Status / date · you / ## Ready for you / ## You're on it / ## Claude's on it / ## Up next / ## Done this session (each: one ### heading per session
     project, "Nothing." when empty; Up next ### Portfolio also carries "Launch: N of M done · link"; ticked items MOVE to Done, no note line) / ## Backlogs.
   Ops (the session applies each with the Claude Docs connector, in order): setDate, insertSection, insertProjectHeading (a run of missing headings is emitted last-wanted first), ensureList (a project with a heading but no list), insertItem, move, replaceItem, removeDuplicate, insertNothing, removeNode,
   setUpNext, setLaunchLine, removeSection, setBacklogLinks; Goals (DISC-415): moveSection (a Goals section out of place goes to the front) and insertGoal (a paragraph in Goals; for a Goals section that insertSection makes in the same plan, `afterId` is null: put it straight after that new heading, last-wanted first).
   Op and output fields, defined:
     `move` — a section move with the connector's own move, which keeps block ids, children and comment threads.
     `replaceItem` — delete plus insert carrying the whole item and every child; used only where the item must be re-written (`--set`, a dropped top-level chip,
       a stale lane text). Apply it verbatim, never as a `move` or a typed sentence.
     `removeDuplicate` — a row on the doc twice: the live lane's item (else the first) stays, the other goes.
     `staleChips` — items with an unanswered comment thread that are moved whole instead of re-written; they keep their old text until the thread is answered.
     `droppedComments` — comment threads a replaceItem, removeDuplicate or removeNode would delete (id, answered or not): bank them before applying.
     `refused` — sections the plan could not clean (e.g. one still holds an item that could not move): one named line in the status, never dropped.
     `holds` — doc rows a pending Mac job names (row id + job path): the job's done/failed file is read before that item changes.
     `answered` — open queue rows whose item the operator moved or ticked in the doc: bank each like a chat answer. `answered` lists open queue rows whose chip the operator flipped (bank like an answer). `unknown` lists row ids the doc holds that no queue or backlog file in this vault checkout has (a stale checkout: pull the vault first; such an item is never called landed). An empty `ops` means the doc is
   already in the layout. `unplaced` lists items naming no project.
   `idleUpNext` (DISC-385) — shown Up next rows that are neither blocked (`blocked by <open ID>`; the shown line then ends "(blocked by X)") nor started (a lane, a queued Mac job): startable rows and rows needing the operator; each has a reason naming the way out.
   Up next source (DISC-328, one for every project): the backlog's `## Up next` (an ordered list of row ids, first five); none -> "Nothing.". A row already in Ready for you,
   You're on it or Claude's on it is never also Up next. The go-live file feeds only the launch count (its groups 1-4, ticked of all).
   DISC-334 (operator s90): no top-level item carries a chip; the section an item sits in is its status. Only the per-project checklist nested under a You're on it item keeps its chips (toMarkdown prints a chip at depth > 0 only). An old top-level chip is dropped when the item is re-written anyway (a move that would have changed its chip, --set, a stale lane text); an item with an unanswered thread is moved whole and listed in `staleChips`.
   DISC-329 (operator s88: "this needs to be bullet proof so it's alway formatted correctly"): the script owns every item's text and chip. `--set ROW=ready|yours|claude|done` (repeatable; `--line ROW=<one plain
   line>` required for done, claude and any row that is not an open ask) re-creates that row's item with the new chip, tick and section together and the script's own text; Up next skips done and moot rows; a struck or closed row's item goes to Done from You're on it,
   Ready for you or Waiting (a live lane in Claude's on it waits for its backlog row to close); `handWritten` lists Ready / You're on it / Done items whose bold line is not "(ID) Title." (an old trailing state line counts as not matching).
   Goals first (DISC-415, operator 29 Nov: goals are part of status; coordinator/status-doc.md): `## Goals` is the first section, straight after the date line. Each project's goals are read from
   its brief's **Goals.** block (`<project>-brief.md` beside the backlog; "None written yet." means none). A goal the doc does not show gets an `insertGoal` op in neutral wording
   (bold name, Target, Now), no chart: the coordinator adds the chart and the line on what moved it and what is next. A doc goal is matched by the brief's goal name or by the first
   four words of its target, so a re-worded heading never gets a second copy. A Goals section that is not first gets a `moveSection`. `goals` lists every goal read, with `onDoc`.
   DISC-426: a project on a Status Board passes `--board-json <its cards read>` (and `--goals-json` for its goals) instead of the doc; the plan is then
   lib/status-board.mjs's ArtifactData `writes` (one batch), with the same --set/--line.
   Usage: node status-layout.mjs --vault <root> --projects PF,DISC,HT --doc <file with the xml of the doc's body node, or - for stdin> | --doc-json <the connector's JSON result, file or ->  [--today YYYY-MM-DD]  */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, basename, join } from "node:path";
import { resolveVaultRoot } from "./lib/vault-root.mjs";
import { neededFromYou, vaultBlobBase } from "./needed-from-you.mjs";
import { openItems, itemTitle } from "./queue-page-sync.mjs";
import { parseBacklog } from "./list-drift-check.mjs";
import { parseStatusDoc, toMarkdown } from "./lib/status-doc.mjs";
import { rankBacklogs } from "./lib/backlog-rank.mjs";
import { boardPlan, briefGoals, parseBoardRead } from "./lib/status-board.mjs";

export const displayName = (project) => { const n = String(project).replace(/^jhd-/, "").replace(/-/g, " "); return n.charAt(0).toUpperCase() + n.slice(1); };
const ID_AT = /\b([A-Z]{2,4}-\d+[a-z]?)\b/;
const prefixOf = (id) => /^([A-Z]{2,4})-/.exec(id)?.[1] ?? null;
const shortTitle = (t) => {
  let x = String(t || "").replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2").replace(/\[\[([^\]]*)\]\]/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "").replace(/~~/g, "").replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+/)[0].replace(/[.!?…]+$/, "");
  if (x.length > 120) {
    x = x.slice(0, 120).replace(/\s+\S*$/, "");
    const o = x.lastIndexOf("("); if (o > x.lastIndexOf(")")) x = x.slice(0, o).trim();
    x = `${x.replace(/[\s,;:(-]+$/, "")}…`;
  }
  return x;
};

/* Go-live file: `## N. group` headings and `- [x] PF-1 · title` lines. */
export function parseGoLive(text) {
  const lines = [];
  let group = null;
  for (const l of String(text).split(/\r?\n/)) {
    const g = /^##\s+(\d+)[a-z]?\./.exec(l);
    if (g) { group = Number(g[1]); continue; }
    const m = /^- \[( |x)\]\s+([A-Z]{2,4}-\d+[a-z]?)\s+·\s+(.*)$/i.exec(l);
    if (m) lines.push({ ticked: m[1].toLowerCase() === "x", id: m[2], title: m[3].trim(), group });
  }
  const before = lines.filter((x) => x.group !== null && x.group <= 4);
  return { lines, done: before.filter((x) => x.ticked).length, total: before.length };
}

function upNextIds(text) {
  const m = /^##\s+Up next\s*$/im.exec(text);
  if (!m) return null;
  const rest = text.slice(m.index + m[0].length).split(/^##\s/m)[0];
  return rest.split(/\r?\n/).filter((l) => /^\s*(?:\d+\.|[-*])\s/.test(l)).map((l) => ID_AT.exec(l)?.[1]).filter(Boolean);
}
const rowTitle = (text, id) => shortTitle(new RegExp(`^\\|\\s*(?:~~)?${id}(?:~~)?\\s*\\|([^|]*)\\|`, "m").exec(text)?.[1] ?? "");

/* DISC-310 amendment (operator s82: "would it be better to perhaps group by status and sub group by project? ... we don't really need running now as a
   specific section if there's a claude's on it status"): the top-level sections ARE the chip values. An item's section always matches its chip. */
export const SECTIONS = ["Ready for you", "You're on it", "Claude's on it", "Up next", "Done this session"];
/* DISC-415: the goals of one project brief. The brief's **Goals.** block is a numbered list, `1. **Name.** Target: ... Number now: ... Next: ...`; none written reads "None written yet.". */
/* the text up to the first sentence end that is outside brackets and followed by a capital: "26 rules at 1.216.0 (29 Nov). Counted by x." reads "26 rules at 1.216.0 (29 Nov)." */
const firstSentence = (t) => { let d = 0; for (let i = 0; i < t.length; i++) { const c = t[i]; if (c === "(" || c === "[") d++; else if (c === ")" || c === "]") d = Math.max(0, d - 1); else if (d === 0 && /[.!?]/.test(c) && /\s[A-Z]/.test(t.slice(i + 1, i + 3))) return t.slice(0, i + 1); } return t; };
export function parseGoals(text) {
  const lines = String(text).split(/\r?\n/), at = lines.findIndex((l) => /^\*\*Goals\.\*\*/.test(l));
  if (at === -1) return [];
  const block = [];
  for (const l of lines.slice(at + 1)) { if (!l.trim()) break; block.push(l); }
  const goals = [];
  for (const l of block) {
    const m = /^\s*\d+\.\s+\*\*(.+?)\*\*\s*(.*)$/.exec(l);
    if (m) goals.push({ name: m[1].replace(/[.:\s]+$/, ""), rest: m[2] });
    else if (goals.length) goals.at(-1).rest += ` ${l.trim()}`;
  }
  const plain = (t) => t.replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2").replace(/\[\[([^\]]*)\]\]/g, "$1").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  return goals.map(({ name, rest }) => {
    const t = plain(rest), tgt = /\bTarget:\s*(.*?)(?=\s(?:Number now|Now)\b|$)/i.exec(t)?.[1]?.trim() ?? "", now = /\b(?:Number now|Now):\s*(.*?)(?=\s(?:Next|Moved by):|$)/i.exec(t)?.[1]?.trim() ?? "";
    return { name, target: tgt.replace(/[\s.]+$/, ""), now: firstSentence(now).replace(/[\s.]+$/, "") };
  });
}
const squash = (t) => String(t).toLowerCase().replace(/\*\*/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const goalOnDoc = (g, text) => { const d = squash(text); return d.includes(squash(g.name)) || (!!g.target && d.includes(squash(g.target).split(" ").slice(0, 4).join(" "))); };
const goalLine = (g) => `**${g.name}.**${g.target ? ` Target: ${g.target}.` : ""}${g.now ? ` Now: ${g.now}.` : ""}`;

/* the chip of an item still in an OLD section (Waiting on you, Running now) is the only status it carries: read once, to place it in the new layout */
const CHIP_SECTION = { 0: "Ready for you", 1: "You're on it", 2: "Done this session", 3: "Claude's on it" };
const OLD_SECTIONS = ["Waiting on you", "Running now", "Go-live"];
const OLD_SECTION_HOME = { "Waiting on you": "Ready for you", "Running now": "Claude's on it" };

/* DISC-329: the states the session may SET on a row (--set ROW=state). The script writes the item for it: section, chip, tick and text move together. */
export const SET_STATES = { ready: "Ready for you", yours: "You're on it", claude: "Claude's on it", done: "Done this session" };
/* the script's own bold line: "(ID) Title." with no state line (DISC-411: the section is the status). A Ready, You're on it or Done item that is not in this form was hand-written
   (a Claude's on it lane line is the lane's own prose); an item still ending in an old state line ("Title. Waiting on you.") is listed too, so --set rewrites it. */
const OLD_STATE_LINE = /\. (?:Needs your decision|Ready for your look|Waiting on you|Claude's on it|Done)\.$/;
const SCRIPT_LINE = (id) => ({ test: (t) => new RegExp(`^\\(${id}\\) .+\\.$`).test(t) && !OLD_STATE_LINE.test(t) });
const LIVE_SECTIONS = ["Running now", "Claude's on it", "You're on it"];
const STALE = /\b(building|measuring|being built|in review|helper session_[A-Za-z0-9]+|fixing review|writing (?:the|a|an|up)|(?:is|are|now|still) (?:running|writing)|running now)\b/i;
const MAC_DIRS = ["queue/mac/pending", "queue/mac/review", "queue/mac/running"];

export function layoutPlan({ vault, prefixes, docXml, today, base = vaultBlobBase(vault), set = {} }) {
  const r = neededFromYou(vault, prefixes);
  if (!r.ok) throw new Error(r.reason);
  const doc = parseStatusDoc(docXml), structure = [], work = [], tail = [], unplaced = [], answered = [], refused = [], droppedComments = [], holds = [], staleChips = [], handWritten = [];
  const names = r.projects.map((p) => ({ prefix: p.prefix, name: displayName(p.project), backlog: p.backlog.file }));
  const { open, formatted } = openItems(r);
  /* every row id the run can see, open or struck or done: a row in none of these files is UNKNOWN (a stale vault checkout), never "landed" */
  const known = new Set(open.keys());
  for (const p of r.projects) for (const f of [p.queue.file, p.backlog.file]) if (f) for (const m of readFileSync(join(vault, f), "utf8").matchAll(/^\|\s*(?:~~)?([A-Z]{2,4}-\d+[a-z]?)(?:~~)?\s*\|/gm)) known.add(m[1]);
  /* DISC-329: rows that are finished (struck in a queue, or a backlog row done or moot; a struck QUEUE ask alone does not end the lane in Claude's on it, only a closed backlog row does) and every row's first text cell, to title an item the script writes */
  const closed = new Set(), backlogClosed = new Set(), cell1 = new Map();
  for (const p of r.projects) {
    if (p.queue.file) for (const l of readFileSync(join(vault, p.queue.file), "utf8").split(/\r?\n/)) { const m = /^\|\s*(~~)?([A-Z]{2,4}-\d+[a-z]?)(?:~~)?\s*\|([^|]*)\|/.exec(l); if (m) { cell1.set(m[2], m[3].replace(/~~/g, "").trim()); if (m[1]) closed.add(m[2]); } }
    if (p.backlog.file) for (const b of parseBacklog(readFileSync(join(vault, p.backlog.file), "utf8"))) { if (!cell1.has(b.id)) cell1.set(b.id, b.cells[1] ?? ""); if (b.struck || b.section === "done" || /^(?:done|moot)\b/i.test(b.status ?? "")) { closed.add(b.id); backlogClosed.add(b.id); } }
  }
  const unknown = [];
  /* Mac work still queued: a pending, review or running job that names the row means the row is not done */
  const macJobs = MAC_DIRS.flatMap((d) => (existsSync(join(vault, d)) ? readdirSync(join(vault, d)).filter((f) => f.endsWith(".md")).map((f) => ({ path: `${d}/${f}`, text: readFileSync(join(vault, d, f), "utf8") })) : []));
  const pendingJob = (id) => macJobs.find((j) => new RegExp(`(?<![A-Za-z0-9-])${id}(?![A-Za-z0-9-])`).test(j.text))?.path ?? null;
  const section = (n) => doc.sections.find((x) => x.name === n);
  const project = (sec, n) => sec?.projects.find((q) => q.name === n);
  const byPrefix = (px) => names.find((x) => x.prefix === px);
  const dateOps = doc.date !== today && doc.dateId ? [{ op: "setDate", id: doc.dateId, value: today, why: `the doc's date line reads ${doc.date}` }] : [];
  const drop = (comments, op, item) => { for (const c of comments) droppedComments.push({ id: c.id, answered: c.answered, op, item }); };
  const refuse = (entry) => refused.push(entry);
  /* the item's own short headline with the in-flight clause cut off (never the queue ask, which carries developer detail); the row's title only when
     the item has none. An item with several ids keeps its own id text, e.g. "(DISC-299/303)"; a single-row item gets "(ID) " in front. */
  const headline = (it) => {
    const t = it.text.replace(/\*\*/g, "").trim(), cut = t.search(STALE);
    let own = (cut > 0 ? t.slice(0, cut) : t).replace(/[\s:;,.…—-]+$/, "");
    if (it.rowId) own = own.replace(new RegExp(`^\\(?${it.rowId}\\)?[\\s:.]*`), "").replace(new RegExp(`\\s*\\(${it.rowId}\\)$`), "");
    own = shortTitle(own).replace(/[.…\s]+$/, "");
    /* never leave a "(" open: the sentence cut or the in-flight cut can land inside a parenthesis ("…(#188. Done.") */
    const open = own.lastIndexOf("("); if (open > own.lastIndexOf(")")) own = own.slice(0, open).replace(/[\s:;,.…—-]+$/, "");
    if (!own && it.rowId) for (const p of r.projects) for (const f of [p.queue.file, p.backlog.file]) if (!own && f && prefixOf(it.rowId) === p.prefix) own = shortTitle(rowTitle(readFileSync(join(vault, f), "utf8"), it.rowId)).replace(/[.…\s]+$/, "");
    return `${it.rowId ? `(${it.rowId}) ` : ""}${own}`;
  };

  for (const [id, s] of Object.entries(set)) {
    if (!SET_STATES[s.state]) throw new Error(`--set ${id}=${s.state}: the state is one of ${Object.keys(SET_STATES).join(", ")}`);
    if (!known.has(id) || !byPrefix(prefixOf(id))) throw new Error(`--set ${id}: no such row in this vault checkout (or not a session project's row)`);
    /* the item format is the chip, the bold "(ID) Title." and ONE plain line: done and claude have no row text to take it from, nor does a ready or yours row that is not an open ask */
    if (!s.line && (s.state === "done" || s.state === "claude" || !formatted.has(id))) throw new Error(`--set ${id}=${s.state} needs its one plain line: add --line ${id}="<what happened, in one sentence>"`);
  }
  /* DISC-329: the item the SCRIPT writes for a row set to a state. The parent supplies a state and at most one plain line; every other word is the row's own title and the item format. */
  const scriptItem = (rowId, state, line) => {
    const title = itemTitle(cell1.get(rowId) || rowId);
    if (state === "done") return `- [x] **(${rowId}) ${title}.**\n  - ${line}`;
    if (state === "claude") return `- [ ] **(${rowId}) ${title}.**\n  - ${line}`;
    if (formatted.has(rowId)) return formatted.get(rowId);
    return `- [ ] **(${rowId}) ${title}.**\n  - ${line}`;
  };
  /* 1. every existing item: where it is, where its chip (or tick, or closed row) says it belongs */
  const itemSections = [...SECTIONS.filter((n) => n !== "Up next"), "Waiting on you", "Running now"];
  const stay = new Map(), seenIds = new Set(), busy = new Set(open.keys()), stuck = new Set();
  const bump = (sec, proj, n = 1) => stay.set(`${sec}|${proj}`, (stay.get(`${sec}|${proj}`) || 0) + n);
  const all = [];
  for (const sname of itemSections) {
    const sec = section(sname);
    if (!sec) continue;
    for (const q of sec.projects) for (const it of q.items) all.push({ sname, proj: q.name, it });
    for (const it of sec.items) all.push({ sname, proj: null, it });
  }
  /* one row, one section: a row on the doc twice keeps the live lane's item (else the first); the other copy goes */
  const dupOf = new Map();
  for (const x of all) if (x.it.rowId && byPrefix(prefixOf(x.it.rowId))) dupOf.set(x.it.rowId, [...(dupOf.get(x.it.rowId) || []), x]);
  const dropped = new Set();
  for (const [rowId, list] of dupOf) {
    if (list.length < 2) continue;
    const keep = list.find((x) => LIVE_SECTIONS.includes(x.sname)) || list[0];
    for (const x of list) if (x !== keep) {
      if (x.it.comments.some((c) => !c.answered)) { refuse({ id: x.it.id, rowId, section: x.sname, reason: "unanswered comment thread", comments: x.it.comments }); stuck.add(x.sname); continue; }
      work.push({ op: "removeDuplicate", id: x.it.id, rowId, keptId: keep.it.id, why: `${rowId} is on the doc twice; the ${LIVE_SECTIONS.includes(keep.sname) ? "live lane's" : "first"} item stays` });
      drop(x.it.comments, "removeDuplicate", x.it.id);
      dropped.add(x.it);
    }
  }
  for (const { sname, proj, it } of all) {
    if (dropped.has(it)) continue;
    const mirrorsQueue = sname === "Waiting on you" || sname === "Ready for you";
    if (it.rowId) seenIds.add(it.rowId);
    if (sname !== "Done this session") { if (it.rowId) busy.add(it.rowId); for (const m of it.text.matchAll(new RegExp(ID_AT, "g"))) busy.add(m[1]); }
    const owner = byPrefix(prefixOf(it.rowId || ID_AT.exec(it.text)?.[1] || ""));
    const home = owner?.name ?? proj;
    if (!home) { unplaced.push({ id: it.id, text: it.text }); continue; }
    const job = it.rowId && byPrefix(prefixOf(it.rowId)) ? pendingJob(it.rowId) : null;
    if (job && !holds.some((h) => h.rowId === it.rowId)) holds.push({ rowId: it.rowId, job });
    const sessionRow = mirrorsQueue && it.rowId && byPrefix(prefixOf(it.rowId));
    if (sessionRow && !known.has(it.rowId) && !unknown.includes(it.rowId)) unknown.push(it.rowId);
    const landed = (sessionRow && !open.has(it.rowId) && known.has(it.rowId)) || (!!it.rowId && owner && closed.has(it.rowId) && !open.has(it.rowId) && sname !== "Done this session" && (!["Claude's on it", "Running now"].includes(sname) || backlogClosed.has(it.rowId)));
    /* DISC-329: a row the session SET: re-created from the script's own text, chip, tick and section together, never a move that keeps the old chip */
    const forced = it.rowId && set[it.rowId];
    if (forced) {
      const fromTo = { section: sname, project: proj }, dest0 = { section: SET_STATES[forced.state], project: home };
      /* DISC-334 (review amber 2): an item with an unanswered thread is moved whole, never re-written: its text (and any old chip) is stale until the thread is answered, so it is named in staleChips */
      if (it.comments.some((c) => !c.answered)) {
        staleChips.push({ id: it.id, rowId: it.rowId, label: it.chip?.label ?? null, to: dest0.section, text: it.text });
        work.push({ op: "move", id: it.id, rowId: it.rowId, from: fromTo, to: dest0, reason: "set", kids: it.kids.length, ...(forced.state === "done" ? { staleText: false, ticked: true } : {}) });
        bump(dest0.section, home);
        if (open.has(it.rowId) && (forced.state === "done" || forced.state === "claude")) answered.push(it.rowId);
        continue;
      }
      work.push({ op: "replaceItem", id: it.id, rowId: it.rowId, from: fromTo, to: dest0, reason: "set", markdown: scriptItem(it.rowId, forced.state, forced.line), comments: it.comments, ...(forced.state === "done" ? { ticked: true } : {}) });
      drop(it.comments, "replaceItem", it.id);
      bump(dest0.section, home);
      if (open.has(it.rowId) && (forced.state === "done" || forced.state === "claude")) answered.push(it.rowId);
      continue;
    }
    if (["Ready for you", "You're on it", "Done this session"].includes(sname) && it.rowId && owner && !SCRIPT_LINE(it.rowId).test(it.text.replace(/\*\*/g, "").trim())) {
      /* when --set cannot rewrite it, say why: an unanswered thread would be dropped, a row this checkout does not hold is unknown to --set */
      const blockedBy = it.comments.some((c) => !c.answered) ? "unanswered comment thread" : !known.has(it.rowId) ? "unknown row" : null;
      handWritten.push({ id: it.id, rowId: it.rowId, section: sname, ...(blockedBy ? { blockedBy } : {}) });
    }
    /* DISC-334 (operator s90): the section an item sits in IS its status; no top-level item carries a chip, so the chip never moves or flags an item. */
    const keepSection = (SECTIONS.includes(sname) && sname !== "Up next" ? sname : (it.chip ? CHIP_SECTION[it.chip.index] : null) ?? OLD_SECTION_HOME[sname]) ?? "Claude's on it";
    let to = it.ticked || landed ? "Done this session" : keepSection;
    let reason = it.ticked ? "ticked" : landed ? "landed" : sname !== to ? "layout" : home !== proj ? "misfiled" : null;
    if (to === "Done this session" && job) { to = "Claude's on it"; reason = "pending"; }
    if (sname === to && home === proj && reason === null) { bump(sname, home); continue; }
    /* DISC-314 1: a ticked item already in Done under its project is where it belongs; moving it again never converges */
    if (sname === "Done this session" && it.ticked && to === sname && home === proj) { bump(sname, home); if (open.has(it.rowId)) answered.push(it.rowId); continue; }
    if (reason === null) reason = "layout";
    /* DISC-314 5: lane text that says the work is still going must not reach Done verbatim: the item is re-created as the row's title + "Done." */
    const rewrite = to === "Done this session" && STALE.test(it.text);
    const threaded = it.comments.some((c) => !c.answered);
    if (rewrite && threaded) { refuse({ id: it.id, rowId: it.rowId, section: sname, reason: "unanswered comment thread", comments: it.comments }); stuck.add(sname); bump(sname, home); continue; }
    /* an old top-level chip is dropped only when the item is re-written anyway; a thread is never detached for it: the item moves whole and the chip is named in staleChips */
    const recreate = rewrite || (!!it.chip && !threaded);
    if (it.chip && threaded && !rewrite) staleChips.push({ id: it.id, rowId: it.rowId, label: it.chip.label, to, text: it.text });
    const from = { section: sname, project: proj }, dest = { section: to, project: home };
    const isDone = to === "Done this session";
    if (!recreate) work.push({ op: "move", id: it.id, rowId: it.rowId, from, to: dest, reason, kids: it.kids.length, ...(isDone ? { staleText: false, ticked: true } : {}) });
    else {
      /* DISC-314 4: everything that enters Done is ticked, the ones the operator did not tick (landed) included */
      const body = rewrite ? { ...it, text: `**${headline(it)}.**` } : it;
      work.push({ op: "replaceItem", id: it.id, rowId: it.rowId, from, to: dest, reason, markdown: toMarkdown({ ...body, ticked: isDone || it.ticked, listKind: "check" }), comments: it.comments, ...(isDone ? { staleText: STALE.test(it.text), ticked: true } : {}) });
      drop(it.comments, "replaceItem", it.id);
    }
    bump(to, home);
    if (it.ticked && open.has(it.rowId)) answered.push(it.rowId);
  }
  /* DISC-329: a row set to a state that the doc does not hold yet is inserted in that state */
  for (const [id, s] of Object.entries(set)) if (!seenIds.has(id)) {
    seenIds.add(id);
    const x = byPrefix(prefixOf(id)), sec = SET_STATES[s.state];
    work.push({ op: "insertItem", section: sec, project: x.name, rowId: id, markdown: scriptItem(id, s.state, s.line) });
    bump(sec, x.name);
    if (open.has(id) && (s.state === "done" || s.state === "claude")) answered.push(id);
  }
  /* open rows the doc does not hold yet: Ready for you, in the item format */
  for (const [id] of open) if (!seenIds.has(id)) {
    const x = byPrefix(prefixOf(id));
    work.push({ op: "insertItem", section: "Ready for you", project: x.name, rowId: id, markdown: formatted.get(id) });
    bump("Ready for you", x.name);
  }

  /* 2. structure: every section, and a heading per session project in it; "Nothing." for the empty ones */
  let prevName = null;
  /* DISC-415: Goals come first. Read each project's brief; the section is inserted first (and Ready for you follows it) when the doc lacks it or holds it out of place. */
  const goals = [];
  for (const x of names) {
    const dir = x.backlog ? dirname(x.backlog) : null, brief = dir ? join(vault, dir, `${basename(dir)}-brief.md`) : null;
    if (brief && existsSync(brief)) for (const g of parseGoals(readFileSync(brief, "utf8"))) goals.push({ project: x.name, ...g });
  }
  const goalsSec = section("Goals");
  if (goals.length || goalsSec) {
    const there = goalsSec ? [...goalsSec.paras, ...goalsSec.items].map((q) => q.text) : [];
    for (const g of goals) g.onDoc = there.some((t) => goalOnDoc(g, t));
    if (!goalsSec) structure.push({ op: "insertSection", name: "Goals", afterSection: null, projects: [], why: "goals come first, straight after the date line" });
    else if (doc.sections[0] !== goalsSec) structure.push({ op: "moveSection", name: "Goals", id: goalsSec.id, nodeIds: goalsSec.nodeIds, to: "first", why: "goals come first, straight after the date line" });
    for (const g of goals.filter((q) => !q.onDoc).reverse()) structure.push({ op: "insertGoal", section: "Goals", project: g.project, name: g.name, afterId: goalsSec?.last ?? null, markdown: goalLine(g), why: "the brief names this goal and the doc does not show it; add its chart and what moved it" });
    prevName = "Goals";
  }
  for (const sname of SECTIONS) {
    const sec = section(sname);
    if (!sec) structure.push({ op: "insertSection", name: sname, afterSection: prevName, projects: names.map((x) => x.name) });
    else {
      /* DISC-314 2: inserts after one anchor stack up newest-first, so a run of missing headings is emitted last-wanted first */
      let prev = null, run = [];
      const flush = () => { for (const name of run.reverse()) structure.push({ op: "insertProjectHeading", section: sname, name, afterId: prev ? prev.last : sec.id }); run = []; };
      for (const x of names) {
        const pr = project(sec, x.name);
        if (!pr) { run.push(x.name); continue; }
        flush();
        prev = pr;
      }
      flush();
    }
    prevName = sname;
    if (sname === "Up next") continue;
    for (const x of names) {
      const pr = project(sec, x.name), n = stay.get(`${sname}|${x.name}`) || 0;
      const nothing = pr?.paras.find((q) => q.text === "Nothing.");
      const incoming = work.some((o) => (o.to?.section || o.section) === sname && (o.to?.project || o.project) === x.name);
      if (!n && !incoming && !nothing) tail.push({ op: "insertNothing", section: sname, project: x.name, afterId: pr?.last ?? null });
      else if ((n || incoming) && nothing) tail.push({ op: "removeNode", section: sname, id: nothing.id, why: "the project has items again" });
    }
  }

  /* DISC-314 3: the connector refuses a move or insert into a project that has no list (shape_mismatch): make the list first */
  const ensured = new Set();
  for (const o of work) {
    const sname = o.to?.section || o.section, pname = o.to?.project || o.project, sec = section(sname);
    if (!sname || !pname || sname === "Up next" || ensured.has(`${sname}|${pname}`)) continue;
    /* a project of a section this plan inserts (or whose heading it inserts) has a heading and no list until this op makes it */
    const pr = sec ? project(sec, pname) : null;
    if (pr && pr.listIds.length) continue;
    ensured.add(`${sname}|${pname}`);
    structure.push(pr ? { op: "ensureList", section: sname, project: pname, afterId: pr.last } : { op: "ensureList", section: sname, project: pname, afterHeading: pname });
  }

  /* 3. Up next */
  const upSec = section("Up next"), upOps = [], idleUpNext = [];
  const classOf = new Map(rankBacklogs(vault, names.map((x) => x.prefix)).rows.map((q) => [q.id, q]));
  for (const x of names) {
    let lines = [], launch = null;
    const dir = x.backlog ? dirname(x.backlog) : null, base0 = dir ? basename(dir) : null;
    const gl = dir && existsSync(join(vault, dir, `${base0}-go-live.md`)) ? parseGoLive(readFileSync(join(vault, dir, `${base0}-go-live.md`), "utf8")) : null;
    /* DISC-328: Up next is ONE source for every project: the backlog's ordered `## Up next`. The go-live file only feeds the launch count. */
    if (gl) launch = `Launch: ${gl.done} of ${gl.total} done · ${base ? `[Full go-live list](${base}/${dir}/${base0}-go-live.md)` : "full list in the vault"}`;
    if (x.backlog) {
      const text = readFileSync(join(vault, x.backlog), "utf8");
      const shown = (upNextIds(text) || []).filter((id) => !busy.has(id) && !closed.has(id)).slice(0, 5);
      /* DISC-385: a shown Up next row is blocked (its line names the blocker), or it is flagged: nothing sits idle in Up next */
      lines = shown.map((id) => { const c = classOf.get(id); return `- (${id}) ${rowTitle(text, id) || id}${c?.class === "blocked-by" ? ` (blocked by ${c.blockers.join(", ")})` : ""}`; });
      for (const id of shown) {
        const c = classOf.get(id)?.class;
        if (!c || c === "busy" || c === "blocked-by" || pendingJob(id)) continue;
        idleUpNext.push({ id, project: x.name, class: c, reason: c === "operator" ? "needs the operator: add it to Ready for you with its ask (--set ROW=ready)" : `not blocked and not started: start it now (${c === "mac" ? "write and queue its Mac job" : "dispatch a lane"}; a lane waiting for a slot is a Claude's on it item), or name its blocker in the row` });
      }
    }
    if (!lines.length) lines = ["Nothing."];
    const pr = project(upSec, x.name);
    const have = (pr?.items || []).map((i) => (i.text === "Nothing." ? "Nothing." : `- ${i.text}`));
    if (!upSec || !pr || have.length !== lines.length || have.some((h, i) => h !== lines[i])) upOps.push({ op: "setUpNext", section: "Up next", project: x.name, replaceId: pr?.listIds[0] ?? null, afterId: pr ? pr.id : null, lines });
    if (launch) {
      const have2 = pr?.paras.find((q) => q.text.startsWith("Launch:"));
      if (!have2 || have2.text !== launch) upOps.push({ op: "setLaunchLine", section: "Up next", project: x.name, id: have2?.id ?? null, text: launch });
    }
  }

  /* 4. clean-up: the Done note, the sections the layout replaced (never one still holding an item that could not move), the backlog links */
  const clean = [];
  const done = section("Done this session");
  for (const q of done?.paras || []) if (q.text !== "Nothing.") {
    const cs = done.comments || [];
    if (cs.some((c) => !c.answered)) refuse({ id: q.id, section: "Done this session", reason: "unanswered comment thread", comments: cs });
    else { clean.push({ op: "removeNode", section: "Done this session", id: q.id, why: "the explanatory note line goes" }); drop(cs, "removeNode", q.id); }
  }
  for (const old of OLD_SECTIONS) {
    const sec = section(old);
    if (!sec) continue;
    const cs = sec.comments || [];
    if (stuck.has(old)) refuse({ section: old, reason: "still holds an item that could not move" });
    else if (cs.some((c) => !c.answered)) refuse({ section: old, id: sec.id, reason: "unanswered comment thread", comments: cs });
    else { clean.push({ op: "removeSection", name: old, id: sec.id, nodeIds: sec.nodeIds, why: old === "Go-live" ? "the go-live list lives in the vault file; its From you part duplicated the Ready for you items" : "the sections are the chip values now (items moved above)" }); drop(cs, "removeSection", sec.id); }
  }
  const bk = section("Backlogs");
  if (base && names.every((x) => x.backlog)) {
    const links = names.map((x) => ({ label: x.name, url: `${base}/${x.backlog}` })), droppedLinks = [];
    for (const it of bk?.items || []) {
      const m = /^\[([^\]]+)\]\((.+)\)$/.exec(it.text);
      if (!m || links.some((l) => l.label === m[1])) continue;
      const file = decodeURI(m[2]).replace(`${base}/`, "");
      const text = existsSync(join(vault, file)) ? readFileSync(join(vault, file), "utf8") : "";
      const qf = file.replace(/-backlog\.md$/, "-queue.md"), qt = existsSync(join(vault, qf)) ? readFileSync(join(vault, qf), "utf8") : "";
      const hasOpen = /^\|\s*(?!~~)[A-Z]{2,4}-\d+\s*\|[^\n]*\|\s*(?:open|waiting on operator|in flight[^|]*)\s*\|/im.test(text) || /^\|\s*(?!~~)[A-Z]{2,4}-\d+\s*\|/m.test(qt);
      if (hasOpen) links.push({ label: m[1], url: m[2] }); else droppedLinks.push(m[1]);
    }
    const have = (bk?.items || []).map((i) => i.text);
    if (!bk || have.length !== links.length || have.some((t, i) => t !== `[${links[i].label}](${links[i].url})`)) clean.push({ op: "setBacklogLinks", id: bk?.listIds[0] ?? null, links, dropped: droppedLinks });
  }
  return { ops: [...dateOps, ...structure, ...work, ...tail, ...upOps, ...clean], goals, idleUpNext, unplaced, answered: [...new Set(answered)], staleChips, handWritten, unknown, refused, droppedComments, holds };
}

/* DISC-314 8: the doc read arrives inline in the session, never as a file: `-` reads stdin; --doc-json takes the connector's JSON result ({ xml }, or the xml as a JSON string) */
function readDoc(doc, docJson) {
  const text = readFileSync(doc === "-" || docJson === "-" ? 0 : doc || docJson, "utf8");
  if (doc) return text;
  const j = JSON.parse(text), xml = typeof j === "string" ? j : j?.xml ?? j?.node?.xml;
  if (typeof xml !== "string" || !xml.trim()) throw new Error("the --doc-json input holds no xml field");
  return xml;
}

/* DISC-329: repeatable --set ROW=state and --line ROW=one plain line */
export function setFlags(a) {
  const set = {}, pairs = (flag) => a.flatMap((x, i) => (x === flag && a[i + 1] ? [a[i + 1]] : [])).map((v) => [v.slice(0, v.indexOf("=")), v.slice(v.indexOf("=") + 1)]);
  for (const [id, state] of pairs("--set")) set[id] = { state };
  for (const [id, line] of pairs("--line")) { if (!set[id]) throw new Error(`--line ${id}: no --set for that row`); set[id].line = line; }
  return set;
}
function main() {
  const a = process.argv.slice(2), get = (k) => { const i = a.indexOf(k); return i !== -1 ? a[i + 1] : undefined; };
  /* DISC-426: a project on a Status Board passes a read of the board (ArtifactData list of `cards`, and of `goals` with --goals-json) instead of the doc; the plan is ArtifactData writes */
  if (get("--vault") && get("--board-json")) {
    try {
      const vault = resolveVaultRoot(get("--vault")), prefixes = String(get("--projects") || "").split(",").filter(Boolean);
      const read = (f) => readFileSync(f === "-" ? 0 : f, "utf8");
      const { cards } = parseBoardRead(read(get("--board-json"))), goals = get("--goals-json") ? parseBoardRead(read(get("--goals-json"))).cards : null;
      const out = boardPlan({ vault, prefixes, cards, goals, briefGoalList: goals ? briefGoals(vault, prefixes, parseGoals) : [], set: setFlags(a) });
      if (out.unknown.length) console.error(`status-layout: ${out.unknown.join(", ")} are on the board but in no queue or backlog file here: the vault checkout is stale (pull it first); they were not called landed`);
      console.log(JSON.stringify(out, null, 2));
    } catch (e) { console.error(`status-layout: ${e.message}`); process.exit(1); }
    return;
  }
  if (!get("--vault") || !(get("--doc") || get("--doc-json"))) { console.error("usage: status-layout --vault <root> --projects PF,DISC (--board-json <ArtifactData cards read|-> [--goals-json <goals read>] | --doc <xml file|-> | --doc-json <connector result file|->) [--set ROW=state --line ROW=text] [--today YYYY-MM-DD]"); process.exit(1); }
  try {
    const out = layoutPlan({ vault: resolveVaultRoot(get("--vault")), prefixes: String(get("--projects") || "").split(","), docXml: readDoc(get("--doc"), get("--doc-json")), today: get("--today") || new Date().toISOString().slice(0, 10), set: setFlags(a) });
    if (out.unknown.length) console.error(`status-layout: ${out.unknown.join(", ")} are on the doc but in no queue or backlog file here: the vault checkout is stale (pull it first); they were not called landed`);
    console.log(JSON.stringify(out, null, 2));
  } catch (e) { console.error(`status-layout: ${e.message}`); process.exit(1); }
}
if (process.argv[1]?.endsWith("status-layout.mjs")) main();
