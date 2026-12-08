/* status-board — DISC-426 (ruling 2026-11-30-status-boards-replace-status-docs; gap named in 1.219.0). The Status doc scripts read and wrote a Claude Doc;
   this is the same layout plan for a project's Status Board, whose state is two collections in the board artifact's database:
     cards  one document per row, doc id = row id: { id, title, line, project, status, assignee, order, body, moved?, goal?, look?, lookUrl? }
     goals  one document per goal: { order, title, short, now, target, start, kind, note, result? }
   A script cannot call the artifact database, so it reads a board read the session made and prints the WRITES that bring the board to the vault's
   truth, each already in db_write's op shape ({ op, path, data, ifVersion }); the session sends each of `batches` (at most 50 ops) as one db_write
   call, then lists the cards back (board-stop.mjs judges that read-back, DISC-465).
   Columns (status): idea, backlog, progress, review, done. The doc's sections map onto them: Ready for you = review (assignee Jarrad), You're on it = progress
   (assignee Jarrad), Claude's on it = progress (assignee Claude), Up next and the rest of the backlog = backlog, Done this session = done.
   What the plan enforces, from the vault's queue and backlog files (the source of truth):
     add       an open row with no card gets one (open -> backlog, in flight -> progress, waiting on operator or an open queue ask -> review, idea/explored -> idea)
     toDone    a card not in done whose row is closed (struck, in the Done section, or done/moot) moves to done; a review card that still carries a look link
               is listed in `lookPending` instead (the look is still his; close it when he says yes)
     toReview  an open ask (open queue row, or a backlog row waiting on operator) whose card is not in review moves to review, assignee Jarrad
     toProgress a row in flight whose card sits in idea or backlog moves to progress, assignee Claude
     set       `--set ROW=ready|yours|claude|done --line ROW="one plain line"` writes that card's column, assignee and line together
     goals     a brief goal with no goal row gets one in neutral wording ("needs a goal" when the brief has none written); nobody invents a target
   Listed, never written: `answered` (a card in done whose queue ask is still open: the operator moved it, bank it as an answer), `unknown` (a card whose
   row is in no file this checkout has: pull the vault, never call it landed), `stale` (a card in review that is no ask and carries no look).
   Every update and delete is pinned with the version the read showed (`ifVersion`), so a board edited since the read refuses the batch instead of losing the edit. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { discoverFiles, tableRows } from "./queue-ids.mjs";
import { parseBacklog, parseStatus } from "../list-drift-check.mjs";

export const COLUMNS = ["idea", "backlog", "progress", "review", "done"];
export const SET_STATES = { ready: { status: "review", assignee: "Jarrad" }, yours: { status: "progress", assignee: "Jarrad" }, claude: { status: "progress", assignee: "Claude" }, done: { status: "done" } };
const OPERATOR = "Jarrad";
const ARTIFACT = /https:\/\/claude\.ai\/artifact\/([A-Za-z0-9_-]+)/;

/* The boards the vault lists: one per row of fleet/status-board-registry.md's table whose Board cell is an artifact link. Empty when the vault has none.
   DISC-465: the table's Holds column names the row prefixes each board shows (comma or space separated), so a row change finds its board;
   the Board cell may carry "(slug <uuid>)", the id a db_list read reports. */
export function registryBoards(vault) {
  let text;
  try { text = readFileSync(join(vault, "fleet", "status-board-registry.md"), "utf8"); } catch { return []; }
  const out = [];
  let holds = -1;
  for (const line of text.split(/\r?\n/)) {
    const c = line.split("|").slice(1, -1).map((x) => x.trim());
    if (c[0] === "Project") { holds = c.findIndex((x) => /^holds$/i.test(x)); continue; }
    const m = c.length >= 2 ? ARTIFACT.exec(c[1]) : null;
    if (m) out.push({ project: c[0], url: m[0], id: m[1], slug: /\(slug ([0-9a-f-]{36})\)/.exec(c[1])?.[1] ?? null, prefixes: holds >= 0 ? (c[holds] || "").match(/[A-Z]{2,4}/g) ?? [] : [] });
  }
  return out;
}

/* A board read, in any shape a session has it: the ArtifactData list result text (one {"id","data","version"} line per document), a JSON array of those,
   a JSON array of plain card objects, or { cards, goals }. Returns { cards, goals } (goals null when the input held none), each item { id, data, version }. */
export function parseBoardRead(input) {
  const norm = (x) => (x && typeof x === "object" && x.data && typeof x.data === "object" ? { id: String(x.id ?? x.data.id), data: x.data, version: x.version ?? null } : x && typeof x === "object" && x.id ? { id: String(x.id), data: x, version: null } : null);
  const list = (a) => (Array.isArray(a) ? a.map(norm).filter(Boolean) : null);
  if (input && typeof input === "object") return Array.isArray(input) ? { cards: list(input), goals: null } : { cards: list(input.cards) ?? [], goals: list(input.goals) };
  const text = String(input ?? "").trim();
  try { return parseBoardRead(JSON.parse(text)); } catch { /* the tool's text form */ }
  const docs = text.split(/\r?\n/).filter((l) => /^\{.*\}$/.test(l.trim())).map((l) => { try { return norm(JSON.parse(l)); } catch { return null; } }).filter(Boolean);
  return { cards: docs, goals: null };
}

const squash = (t) => String(t ?? "").toLowerCase().replace(/^\s*outcome:\s*/i, "").replace(/\*\*/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const displayName = (project) => { const n = String(project).replace(/^jhd-/, "").replace(/-/g, " "); return n.charAt(0).toUpperCase() + n.slice(1); };
const plainTitle = (t) => {
  let x = String(t || "").replace(/~~/g, "").replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2").replace(/\[\[([^\]]*)\]\]/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "").replace(/<br>/g, " ").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  x = x.split(/(?<=[.!?])\s+/)[0].replace(/[.!?…:]+$/, "");
  return x.length > 110 ? `${x.slice(0, 110).replace(/\s+\S*$/, "").replace(/[\s,;:(-]+$/, "")}…` : x;
};

/* Every row of the named prefixes, from the vault: id -> { want: column or null (closed rows: "done"), ask, inFlight, closed, title, project, file } */
export function vaultRows(vault, prefixes) {
  const reg = discoverFiles(vault), rows = new Map(), files = [];
  const want = [...new Set(prefixes.map((p) => String(p).trim()).filter(Boolean))];
  const unknownPrefix = want.filter((p) => !reg.byPrefix.has(p));
  if (unknownPrefix.length) throw new Error(`unknown project prefix: ${unknownPrefix.join(", ")}`);
  for (const prefix of want) {
    const e = reg.byPrefix.get(prefix), project = displayName(e.project);
    if (e.backlog && existsSync(join(vault, e.backlog))) {
      const text = readFileSync(join(vault, e.backlog), "utf8");
      files.push(e.backlog);
      for (const r of parseBacklog(text)) {
        if (r.prefix !== prefix) continue;
        const kind = parseStatus(r.status)?.kind ?? null;
        const closed = r.struck || r.section === "done" || /^(?:done|moot)\b/i.test(r.status ?? "");
        const want = closed ? "done" : kind === "open" ? "backlog" : kind === "in-flight" ? "progress" : kind === "waiting" ? "review" : kind === "idea" || kind === "explored" ? "idea" : null;
        rows.set(r.id, { id: r.id, want, closed, ask: !closed && kind === "waiting", inFlight: !closed && kind === "in-flight", title: plainTitle(r.cells[1]), project, file: e.backlog });
      }
    }
    if (e.queue && existsSync(join(vault, e.queue))) {
      const text = readFileSync(join(vault, e.queue), "utf8");
      files.push(e.queue);
      for (const r of tableRows(text)) {
        if (r.prefix !== prefix) continue;
        const c = r.line.split("|").slice(1, -1).map((x) => x.trim());
        const open = !r.struck, prev = rows.get(r.id);
        /* a queue ask is the operator's: open -> review; struck -> it no longer holds the card (the backlog row, when there is one, decides) */
        if (open) rows.set(r.id, { ...(prev || {}), id: r.id, want: "review", closed: false, ask: true, inFlight: false, title: prev?.title || plainTitle(c[1] ?? ""), project, file: e.queue });
        else if (!prev) rows.set(r.id, { id: r.id, want: "done", closed: true, ask: false, inFlight: false, title: plainTitle(c[1] ?? ""), project, file: e.queue });
      }
    }
  }
  return { rows, files };
}

/* DISC-415 goals, read from each project's brief (`<project>-brief.md` beside the backlog, or projects/<name>/<name>-brief.md) through status-layout's parser. */
export function briefGoals(vault, prefixes, parseGoals) {
  const reg = discoverFiles(vault), seen = new Set(), out = [];
  for (const p of prefixes) {
    const e = reg.byPrefix.get(p);
    if (!e || seen.has(e.project)) continue;
    seen.add(e.project);
    const short = e.project.replace(/^jhd-/, "");
    for (const f of [`projects/${e.project}/${e.project}-brief.md`, `projects/${short}/${short}-brief.md`]) {
      if (!existsSync(join(vault, f))) continue;
      const text = readFileSync(join(vault, f), "utf8");
      for (const g of parseGoals(text)) out.push({ ...g, project: displayName(e.project) });
      break;
    }
  }
  return out;
}
/* a goal is on the board when a row's title or short contains the brief's name (or the reverse), or most of their words match (a re-worded title never gets a second row) */
const words = (t) => new Set(squash(t).split(" ").map((w) => w.replace(/(?:ed|s)$/, "")).filter((w) => w.length > 3));
const overlap = (a, b) => { const x = words(a), y = words(b), n = Math.min(x.size, y.size); return n ? [...x].filter((w) => y.has(w)).length / n : 0; };
const goalOnBoard = (g, goals) => goals.some(({ data }) => { const have = [data.title, data.short].map(squash).filter(Boolean), name = squash(g.name); return have.some((h) => h.includes(name) || name.includes(h)) || overlap(g.name, data.title) >= 0.6; });

export const BATCH_MAX = 50; /* db_write takes at most 50 ops in one call */
export function boardPlan({ vault, prefixes, cards = [], goals = null, briefGoalList = [], set = {}, now = new Date().toISOString(), requireVersions = true }) {
  const { rows } = vaultRows(vault, prefixes);
  const mine = new Set(prefixes);
  const byId = new Map(cards.map((c) => [c.id, c]));
  const writes = [], added = [], toDone = [], toReview = [], toProgress = [], lookPending = [], answered = [], unknown = [], stale = [], setRows = [];
  /* review A2: an update to an existing card without its version would be refused by the server; a read with no versions (out_dir files, plain objects) cannot plan writes */
  const pin = (c) => { if (c.version != null) return { ifVersion: c.version }; if (requireVersions) throw new Error(`${c.id} has no version in the read: list the cards without out_dir so every update can be pinned`); return {}; };
  const update = (c, data) => writes.push({ op: "update", path: `cards/${c.id}`, data, ...pin(c) });
  const maxOrder = Math.max(0, ...cards.map((c) => Number(c.data.order) || 0));
  /* --set first: the session's own call on a row wins over every rule below for that row */
  for (const [id, { state, line }] of Object.entries(set)) {
    const to = SET_STATES[state];
    if (!to) throw new Error(`--set ${id}=${state}: state must be one of ${Object.keys(SET_STATES).join(", ")}`);
    if ((state === "done" || state === "claude") && !line) throw new Error(`--set ${id}=${state} needs --line ${id}="<one plain line>"`);
    const c = byId.get(id), r = rows.get(id);
    const data = { status: to.status, ...(to.assignee ? { assignee: to.assignee } : {}), ...(line != null ? { line } : {}), moved: now };
    if (c) update(c, data);
    else if (r) writes.push({ op: "set", path: `cards/${id}`, data: { id, title: r.title, line: line ?? "", project: r.project, assignee: to.assignee ?? "Claude", order: maxOrder + 1, body: `Source: vault \`${r.file}\``, ...data } });
    else throw new Error(`--set ${id}: no card on the board and no row in this vault checkout (pull the vault first)`);
    setRows.push(id);
  }
  for (const c of cards) {
    if (setRows.includes(c.id)) continue;
    const prefix = /^([A-Z]{2,4})-/.exec(c.id)?.[1];
    if (!prefix || !mine.has(prefix)) continue;
    const r = rows.get(c.id), d = c.data;
    if (!r) { unknown.push(c.id); continue; }
    if (r.closed) {
      if (d.status === "done") continue;
      if (d.status === "review" && (d.lookUrl || d.look)) { lookPending.push(c.id); continue; }
      update(c, { status: "done", moved: now }); toDone.push(c.id); continue;
    }
    if (d.status === "done") { if (r.ask) answered.push(c.id); continue; }
    /* review R2: an ask sits in review (Ready for you) or in progress with Jarrad (You're on it, `--set yours`); both are his */
    if (r.ask && d.status !== "review" && !(d.status === "progress" && d.assignee === OPERATOR)) { update(c, { status: "review", assignee: OPERATOR, moved: now }); toReview.push(c.id); continue; }
    if (r.inFlight && (d.status === "backlog" || d.status === "idea")) { update(c, { status: "progress", assignee: "Claude", moved: now }); toProgress.push(c.id); continue; }
    if (d.status === "review" && !r.ask && !d.lookUrl && !d.look && d.assignee === OPERATOR) stale.push(c.id);
  }
  let order = maxOrder;
  for (const r of rows.values()) {
    if (byId.has(r.id) || setRows.includes(r.id) || r.closed || !r.want) continue;
    writes.push({ op: "set", path: `cards/${r.id}`, data: { id: r.id, title: r.title, line: "", project: r.project, status: r.want, assignee: r.ask ? OPERATOR : "Claude", order: ++order, body: `Source: vault \`${r.file}\``, moved: now } });
    added.push(r.id);
  }
  const goalsAdded = [];
  if (Array.isArray(goals)) {
    let gOrder = Math.max(0, ...goals.map((g) => Number(g.data.order) || 0));
    const taken = new Set(goals.map((g) => g.id));
    for (const g of briefGoalList) {
      if (goalOnBoard(g, goals)) continue;
      let n = goals.length + goalsAdded.length + 1; while (taken.has(`g${n}`)) n++; taken.add(`g${n}`);
      const none = /needs a goal|none written/i.test(`${g.name} ${g.target}`) || !g.target;
      const title = g.name.replace(/^\s*outcome:\s*/i, "");
      writes.push({ op: "set", path: `goals/g${n}`, data: { order: ++gOrder, title, short: title.split(/[:,.]/)[0].slice(0, 40), kind: none ? "unset" : "unmeasured", note: none ? "Jarrad sets the outcome line." : `Target: ${g.target}.${g.now ? ` Now: ${g.now}.` : ""}`, now: 0, start: 0, target: 0 } });
      goalsAdded.push(g.name);
    }
  }
  const batches = []; for (let i = 0; i < writes.length; i += BATCH_MAX) batches.push(writes.slice(i, i + BATCH_MAX));
  return { writes, batches, added, toDone, toReview, toProgress, set: setRows, goalsAdded, goalsChecked: Array.isArray(goals), lookPending, answered, unknown, stale };
}

/* For the Stop hook: is this read-back of the board in step with the vault? A reason string, or null (in step, or cannot be judged: fail-open, a hook
   that blocks on its own failure loops the operator). Prefixes default to the ones the cards carry that the vault knows. */
export function boardLayoutIssue({ vault, cards, goals = null, prefixes, parseGoals }) {
  try {
    if (!vault || !Array.isArray(cards) || !cards.length) return null;
    const reg = discoverFiles(vault);
    /* review R1: a board judges only the projects it is working on, the prefixes with at least one card not in done; a done card kept from another project (CV-132 on the Portfolio board) never pulls that project's backlog in */
    const wanted = prefixes ?? [...new Set(cards.filter((c) => c.data?.status !== "done").map((c) => /^([A-Z]{2,4})-/.exec(c.id)?.[1]).filter((p) => p && reg.byPrefix.has(p)))];
    if (!wanted.length) return null;
    const plan = boardPlan({ vault, prefixes: wanted, cards, goals, briefGoalList: goals && parseGoals ? briefGoals(vault, wanted, parseGoals) : [], requireVersions: false });
    if (!plan.writes.length) return null;
    const named = [...plan.toDone.map((x) => `${x} to done`), ...plan.toReview.map((x) => `${x} to review`), ...plan.toProgress.map((x) => `${x} to progress`), ...plan.added.map((x) => `add ${x}`), ...plan.goalsAdded.map((x) => `goal "${x}"`)];
    return `Stop check (DISC-426): the Status Board is out of step with the vault: ${plan.writes.length} write(s) still wanted (${named.slice(0, 4).join("; ")}${named.length > 4 ? "; …" : ""}). Run \`status-layout.mjs --vault <vault> --projects ${wanted.join(",")} --board-json <the read>\` on a fresh read of the board's cards (db_list, collection cards, limit 1000), send each of its \`batches\` as one db_write call (its ops are ready to send), list the cards back, then end the turn.`;
  } catch { return null; }
}
