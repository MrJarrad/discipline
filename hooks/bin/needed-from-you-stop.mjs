#!/usr/bin/env node
/* Stop — DISC-179(1), lesson 2026-10-16-status-drift-drop-miss-unseen-ready
   (operator: "needed from you has become not the way you combine things").
   The rule "every status reply ends with the Needed-from-you block, built
   by needed-from-you.mjs" existed and nothing checked it. This hook does, at
   stop, on the final assistant message of the turn:

   a) The message has a `## Needed from you` heading: it must be the LAST `## `
      heading, carry a `### <PFX> — <project>` heading per project, and name
      every open row ID the script prints for those prefixes. (Chat prints rows
      as numbered items, so IDs are compared, not table text.) Prefixes come
      from the `###` headings inside the message's own block.
   b) A `row-add.mjs` call this turn (its marker, lib/row-marker.mjs) or a
      `## Build in Progress` / `## Upcoming` heading (DISC-197; the script
      prints Upcoming above the block) means a status reply / new ask: the message
      must then carry the block, with a heading for each marker prefix.
   c) DISC-288: when the block links the vault's Status doc, it need only
      carry this turn's new asks (by row ID) plus that link line; old rows live on
      the Status doc, not in the thread.
   d) s79 (operator: "it's not been what the last couple of session automatically did"): DISC-288
      is enforced, not advised. With the Status doc configured in the vault, a status reply
      must carry the exact `Full list:` link line (a full block reprinted inline is refused), and
      must follow a write to the Status doc this turn (an `update` or `batch` tool call naming the
      doc id), so Running now and Done this session are current before the reply.
   Otherwise (an automated wake with nothing new, a wrapped session) it allows.
   A failure blocks once (`stop_hook_active` set -> allow, no loop). No
   vault (DISCIPLINE_VAULT_ROOT, ~/JHD/vault, the cloud clone) -> silent exit 0, like the commit gate.            */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { neededFromYou } from "../scripts/needed-from-you.mjs";
import { readMarkers } from "../scripts/lib/row-marker.mjs";
import { reprintedIds, stateChangeOf } from "../scripts/lib/doc-sync-check.mjs";
import { parseStatusDoc } from "../scripts/lib/status-doc.mjs";
import { docLayoutIssue } from "../scripts/lib/doc-layout-check.mjs";
import { pinnedChecklistIds, pinnedChecklistUrl } from "../scripts/lib/pinned-checklist.mjs";
import { resolveVault, stopVerdict } from "../scripts/lib/resolve-vault.mjs";
import { registryBoards, parseBoardRead, boardLayoutIssue } from "../scripts/lib/status-board.mjs";
import { parseGoals } from "../scripts/status-layout.mjs";

/* s81: a turn started by the harness, not the operator: a notification wrapper, a GitHub wake, a helper's message. */
const WRAPPERS = [/<system-reminder>[\s\S]*?<\/system-reminder>/g, /<wake\b[\s\S]*?<\/wake>/g, /<cross-session-message\b[\s\S]*?<\/cross-session-message>/g, /<task-notification>[\s\S]*?<\/task-notification>/g];
/* Anchored (review AMBER 2): a wake is a user entry made ONLY of harness wrappers. Strip them; any text left is the operator's. */
export function isWake(text) {
  let rest = String(text || ""), n = 0;
  for (const re of WRAPPERS) rest = rest.replace(re, () => { n++; return ""; });
  return n > 0 && rest.trim() === "";
}
const HEAD = /^## Needed from you\s*$/m;
const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.filter((b) => b?.type === "text").map((b) => b.text).join("\n") : "");
const isToolResult = (c) => Array.isArray(c) && c.some((b) => b?.type === "tool_result");

/* The last assistant text after the last real user message, that message's timestamp, and whether this turn wrote to
   the Status doc (an `update`/`batch` MCP call whose input names one of `docIds`: the artifact id and the doc UUID
   the Claude Docs connector sends as container.id; see pinnedChecklistIds). */
/* DISC-346: a thread reply is a `create` call (object "utterance"), which this hook never collects; a `batch` whose members are all utterances is the same reply and is not a rewrite.
   Any other batch member (an update, a `set` that ticks a checklist item) is. */
export const commentOnly = (input) => Array.isArray(input?.batch) && input.batch.length > 0 && input.batch.every((m) => m?.object === "utterance");
const COMMENT_WAKE = /\[Artifact comment sent to Claude\]/;
/* DISC-426: a project on a Status Board writes its cards and goals with ArtifactData (url = the board). A write to `cards` or `goals` of a board the vault's
   registry lists counts as the status write; one that only touches `comments` is a reply, like commentOnly. A list/query/get of `cards` (or `goals`)
   after the last write is the read-back the layout check judges. */
const BOARD_COLLECTIONS = /^(?:cards|goals)$/;
const BOARD_WRITES = new Set(["set", "update", "delete", "str_replace"]);
const isArtifactData = (name) => /(?:^|__)ArtifactData$/.test(name || "");
const onBoard = (input, boardIds) => boardIds.some((id) => String(input?.url || "").includes(id));
export function boardWrite(input) {
  if (input?.action === "batch") return Array.isArray(input.writes) && input.writes.some((w) => BOARD_COLLECTIONS.test(w?.collection || ""));
  return BOARD_WRITES.has(input?.action) && BOARD_COLLECTIONS.test(input?.collection || "");
}
/* review A1: only a whole-collection read can be judged: a `list` with no cursor and no out_dir. A get, a filtered query, a cursor page or an out_dir read is
   still a read-back, but a partial one, so the check allows it (fail open) rather than calling the missing cards absent. */
const boardReadOf = (input) => (["list", "query", "get"].includes(input?.action) && BOARD_COLLECTIONS.test(input?.collection || "") ? { collection: input.collection, whole: input.action === "list" && !input.out_dir && !input.query?.cursor } : null);
function boardDocs(text, whole) {
  if (!whole || /next_cursor|more (?:saved )?documents/i.test(String(text))) return null;
  return parseBoardRead(text).cards;
}
export function lastTurn(transcriptText, docIds, boardIdList = []) {
  const ids = (Array.isArray(docIds) ? docIds : []).filter(Boolean);
  const boardIds = (Array.isArray(boardIdList) ? boardIdList : []).filter(Boolean);
  const docId = ids.length || boardIds.length ? [...ids, ...boardIds] : null;
  let userTs = "", text = null, docWritten = false, answered = [], docWrites = [], wake = false, stateChanges = [], commentWake = false;
  /* DISC-328: the last doc read after this turn's last doc write. A full read is { xml }; a sinceRev read holding only gaps means "unchanged since the last
     full read" (any earlier turn); a sinceRev read with content is { partial: true } and cannot be judged; no read after the write is { xml: null }. */
  let readBack = { xml: null }, lastFull = null;
  const readCalls = new Map();
  for (const line of transcriptText.split("\n")) {
    if (!line) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    const c = e.message?.content;
    if (e.type === "user" && !isToolResult(c)) { userTs = e.timestamp || ""; text = null; docWritten = false; answered = []; docWrites = []; stateChanges = []; wake = isWake(textOf(c)); commentWake = COMMENT_WAKE.test(textOf(c)) && ids.some((id) => textOf(c).includes(id)); readBack = { xml: null }; }
    else if (e.type === "user" && Array.isArray(c)) {
      for (const b of c) {
        const call = b?.type === "tool_result" ? readCalls.get(b.tool_use_id) : null;
        if (!call) continue;
        if (call.board) {
          if (b.is_error) continue;
          const docs = boardDocs(textOf(b.content), call.whole), prev = readBack.board || { cards: null, goals: null };
          readBack = docs ? { xml: null, board: { ...prev, [call.board]: docs } } : call.board === "cards" ? { xml: null, board: { ...prev, partial: true } } : readBack;
          continue;
        }
        let data; try { data = JSON.parse(textOf(b.content)).data; } catch { continue; }
        const xml = data?.xml;
        if (typeof xml !== "string") continue;
        if (!call.named && !/heading='1'[^>]*>\s*<text[^>]*>Status</.test(xml)) continue;
        if (!/sinceRev=/.test(xml)) { lastFull = xml; readBack = { xml }; }
        else if (!/<(?:paragraph|list|listItem)\b/.test(xml)) readBack = lastFull ? { xml: lastFull } : { xml: null };
        else readBack = { xml: null, partial: true };
      }
    }
    else if (e.type === "assistant") {
      const t = textOf(c); if (t.trim()) text = t;
      if (Array.isArray(c)) for (const b of c) if (b?.type === "tool_use" && b.name === "Bash") for (const m of String(b.input?.command || "").matchAll(/lane-end\.mjs[^\n]*?--id\s+([A-Z]{2,4}-\d+[a-z]?)/g)) if (!answered.includes(m[1])) answered.push(m[1]);
      if (Array.isArray(c)) for (const b of c) if (b?.type === "tool_use") { const k = stateChangeOf(b.name, b.input); if (k && !stateChanges.includes(k)) stateChanges.push(k); }
      if (docId && Array.isArray(c)) for (const b of c) if (b?.type === "tool_use" && /^mcp__.*__read$/.test(b.name || "")) readCalls.set(b.id, { named: ids.some((id) => JSON.stringify(b.input || {}).includes(id)) });
      if (boardIds.length && Array.isArray(c)) for (const b of c) {
        if (b?.type !== "tool_use" || !isArtifactData(b.name) || !onBoard(b.input, boardIds)) continue;
        const read = boardReadOf(b.input);
        if (read) readCalls.set(b.id, { board: read.collection, whole: read.whole });
        else if (boardWrite(b.input)) { docWrites.push(b.input || {}); docWritten = true; readBack = { xml: null, board: null }; }
      }
      if (docId && Array.isArray(c)) for (const b of c) if (b?.type === "tool_use" && /^mcp__.*__(update|batch)$/.test(b.name || "") && ids.some((id) => JSON.stringify(b.input || {}).includes(id)) && !commentOnly(b.input)) { docWrites.push(b.input || {}); readBack = { xml: null }; }
      if (docId && Array.isArray(c) && c.some((b) => b?.type === "tool_use" && /^mcp__.*__(update|batch)$/.test(b.name || "") && ids.some((id) => JSON.stringify(b.input || {}).includes(id)) && !commentOnly(b.input))) docWritten = true;
    }
  }
  return docId ? { userTs, text, docWritten, answered, docWrites, wake, stateChanges, commentWake, docReadBack: readBack } : { userTs, text, wake };
}

/* DISC-302 / DISC-334 (operator s90: "we have to be much more on top of moving items to where they should be"): a row answered this turn must be named in a doc write
   of this turn (its item was moved or re-written to Done). There is no chip to change any more: an item's section is its status. */
export function rowWrittenFor(id, docWrites, readBackXml) {
  /* a plain `move` is addressed by block id (the connector keeps ids on a move), so the row's block ids come from the read-back as well as its text id */
  let blocks = [];
  try { if (readBackXml) { const d = parseStatusDoc(readBackXml); blocks = d.sections.flatMap((x) => [...x.items, ...x.projects.flatMap((q) => q.items)]).filter((i) => i.rowId === id).map((i) => i.id); } } catch { /* an unreadable read-back falls back to the text id */ }
  const re = (x) => new RegExp(`(?<![A-Za-z0-9.-])${x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9-])`);
  const res = [id, ...blocks].map(re);
  return (docWrites || []).some((call) => { const t = JSON.stringify(call || {}); return res.some((r) => r.test(t)); });
}
function checkReply({ text: raw, userTs, vault, sessionId, docWritten, answered = [], docWrites = [], wake = false, stateChanges = [], commentWake = false, docReadBack }) {
  // a heading inside a fenced code block is not a heading
  const text = raw && raw.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, "");
  if (text && /^\s*This session is wrapped/i.test(text)) return null;
  /* DISC-324 (operator s87): runs before the empty-text exit, because a wake that merged something has no text. The reason asks for the doc write and
     never for a reply: a wake with no new ask still ends with no chat text (lesson 2026-11-14-s87-parent-lessons item 1). */
  /* DISC-346 (operator 16 Nov: "make sure this just keeps happening with every update or change"): an operator's doc comment is an answer; the turn it starts rewrites the item. A reply in the thread alone is not that. */
  if (commentWake && docWritten === false) return "Stop check (DISC-346): the operator answered on the Status doc, and this turn never rewrote the item. A comment-thread reply does not replace it. Run `status-layout.mjs --set <ROW>=done --line \"<what is true now>\"` (answered: moved out of Ready for you; still open: text says only what is left), apply its ops, then end the turn.";
  if (stateChanges.length && docWritten === false) return `Stop check (DISC-324): this turn changed state (${stateChanges.join(", ")}) but never wrote to the Status doc or Board. Run \`status-layout.mjs\` (\`--board-json\` with a read of the board's cards on a board project) and apply its ops or writes now, then end the turn${wake ? " with no chat text" : "; add chat text only if this turn raised a new ask"}.`;
  /* DISC-328: a turn that wrote the Status doc leaves it in the agreed layout. The hook cannot call the connector, so it judges the last doc read after the
     turn's last write (docReadBack, from lastTurn). A caller that passes no docReadBack (older callers) is not judged; an unjudgeable read (partial) is allowed. */
  /* DISC-426: a turn that wrote a Status Board leaves it in step with the vault; judged on the cards read back after the last write */
  if (docWritten === true && docReadBack && "board" in docReadBack) {
    if (docReadBack.board?.partial && !docReadBack.board?.cards) return null;
    if (!docReadBack.board?.cards) return `Stop check (DISC-426): this turn wrote the Status Board but never read its cards back after the last write, so it is unchecked. Read the cards back (ArtifactData list of \`cards\`, no out_dir), run \`status-layout.mjs --board-json -\` on it and send any writes, then end the turn${wake ? " with no chat text" : ""}.`;
    const issue = boardLayoutIssue({ vault, cards: docReadBack.board.cards, goals: docReadBack.board.goals, parseGoals });
    if (issue) return issue;
  } else if (docWritten === true && docReadBack && !docReadBack.partial) {
    if (!docReadBack.xml) return `Stop check (DISC-328): this turn wrote the Status doc but never read it back after the last write, so its layout is unchecked. Read the doc back (view), run \`status-layout.mjs\` on it and apply any ops, then end the turn${wake ? " with no chat text" : ""}.`;
    const issue = docLayoutIssue({ vault, docXml: docReadBack.xml });
    if (issue) return issue;
  }
  if (!text) return null;
  const markers = readMarkers(vault).filter((m) => m.ts > userTs && (!m.session || !sessionId || m.session === sessionId));
  /* s81 (operator: "you've started status updates in the thread again"): an automated wake that raised no new ask gets no chat text. */
  if (wake && markers.length === 0) return "Stop check (s81): this turn started from an automated wake (a GitHub event, a helper's message or a background completion) and raised no new ask, so it gets no chat text at all; the result goes to the Status doc. End the turn with no text.";
  const hasHead = HEAD.test(text);
  const status = hasHead || markers.length > 0 || /^## (Build in Progress|Upcoming)\s*$/m.test(text);
  if (!status) return null;
  const mPrefixes = [...new Set(markers.map((m) => m.prefix))];
  const how = "End the reply with the `## Needed from you` block exactly as `node <plugin>/hooks/scripts/needed-from-you.mjs --vault <vault> --projects <PFX,...>` prints it (every open row, each project under `### <PFX> — <project>`), as the last section.";
  if (!hasHead) return `Stop check (DISC-179): this reply is a status reply or raises a new ask but has no \`## Needed from you\` block. ${how}`;
  const idx = text.search(HEAD);
  const block = text.slice(idx);
  if (/^## (?!Needed from you)/m.test(block.slice(block.indexOf("\n") + 1))) return `Stop check (DISC-179): \`## Needed from you\` must be the last section of the reply. ${how}`;
  /* DISC-288: the short form — only this turn's new asks plus one line linking the pinned
     checklist (its URL read from the vault), matched as that exact line. Anything else is the full-block check below. */
  /* DISC-426: the Full list link may name the vault's Status doc or any Status Board in the registry */
  const urls = [pinnedChecklistUrl(vault), ...registryBoards(vault).map((b) => b.url)].filter(Boolean), url = urls[0] ?? null;
  if (url && block.split("\n").some((l) => urls.some((u) => [`Full list: [Status](${u})`, `Full list: [Needed from you](${u})`].includes(l.trim())))) {
    const unlisted = [...new Set(markers.map((m) => m.id).filter(Boolean))].filter((id) => !new RegExp(`(?<![A-Za-z0-9-])${id}(?![A-Za-z0-9-])`).test(block));
    if (unlisted.length) return `Stop check (DISC-288): the short Needed-from-you block omits row(s) added this turn: ${unlisted.join(", ")}. List each new ask, then the one link line to the Status doc.`;
    const old = reprintedIds(block, markers.map((m) => m.id).filter(Boolean));
    if (old.length) return `Stop check (DISC-309): ${old.join(", ")} already on the Status doc, so the reply must not print it again. Update the item on the doc only and name just the rows added this turn, plus the Full list link.`;
    if (docWritten === false) return `Stop check (DISC-288): a status reply comes after the Status doc is brought current this turn. Run \`queue-page-sync.mjs\`, apply its lines to the doc (Running now checked with get_session, Done this session, Waiting on you), then reply with the new asks and the Full list link.`;
    /* DISC-302 / DISC-334: a row answered this turn (lane-end --id) has its item moved in this turn's doc write. */
    const unmoved = answered.filter((id) => !rowWrittenFor(id, docWrites, docReadBack?.xml));
    if (unmoved.length) return `Stop check (DISC-302): ${unmoved.join(", ")} answered this turn, but no update call to the Status doc this turn names that row. Run \`status-layout.mjs --set ${unmoved[0]}=done --line ${unmoved[0]}="<one plain line>"\` (an item is moved, never relabelled: the section is its status), apply its ops, then reply.`;
    return null;
  }
  if (url) return `Stop check (DISC-288): the vault names a Status doc or Board, so a status reply carries only this turn's new asks plus the exact line \`Full list: [Status](<this project's board, or ${url}>)\`, not the queue reprinted inline. Update the board first, then reply.`;
  const prefixes = [...new Set([...block.matchAll(/^### ([A-Z]{2,4}) — /gm)].map((m) => m[1]).concat(mPrefixes))];
  if (!prefixes.length) return `Stop check (DISC-179): the Needed-from-you block has no \`### <PFX> — <project>\` heading, so it was not built by the script. ${how}`;
  const missingHeads = mPrefixes.filter((p) => !new RegExp(`^### ${p} — `, "m").test(block));
  if (missingHeads.length) return `Stop check (DISC-179): a row was added for ${missingHeads.join(", ")} this turn but the block has no section for it. ${how}`;
  const r = neededFromYou(vault, prefixes);
  if (!r.ok) return `Stop check (DISC-179): ${r.reason}. ${how}`;
  const want = r.projects.flatMap((p) => [...p.queue.rows, ...p.backlog.rows].map((x) => x.id));
  const missing = want.filter((id) => !new RegExp(`(?<![A-Za-z0-9-])${id}(?![A-Za-z0-9-])`).test(block));
  if (missing.length) return `Stop check (DISC-179): the Needed-from-you block omits open row(s) ${missing.join(", ")}. Print the script's full block, not only the newest asks. ${how}`;
  return null;
}

/* DISC-328 lock row (operator s88: "the idea is to use the status doc as much as possible for tasks, so the thread can clean for discussion or new things/conversation"):
   a turn that only changed task state and raised no new ask (no row-add marker) leaves its result on the doc; a status-shaped reply in the thread is held. It is judged last, so a
   wrong doc or a missing chip is still named first. A plain answer to the operator is never held. */
export function check(args) {
  const reason = checkReply(args);
  if (reason !== null) return reason;
  const { text, userTs, vault, sessionId, stateChanges = [] } = args;
  if (!text || !stateChanges.length || /^\s*This session is wrapped/i.test(text)) return null;
  const body = text.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, "");
  if (!(HEAD.test(body) || /^## (Build in Progress|Upcoming)\s*$/m.test(body))) return null;
  if (readMarkers(vault).some((m) => m.ts > userTs && (!m.session || !sessionId || m.session === sessionId))) return null;
  return `Stop check (DISC-328): this turn only changed task state (${stateChanges.join(", ")}) and raised no new ask, so the result lives on the Status doc, not in the thread. End the turn with no status reply; speak only to discuss something or raise a new ask.`;
}

function main() {
  const found = resolveVault({ need: "" }); if (!found) return;
  let input; try { input = JSON.parse(readFileSync(0, "utf8")); } catch { return; }
  if (input.stop_hook_active || !input.transcript_path) return;
  let t; try { t = readFileSync(input.transcript_path, "utf8"); } catch { return; }
  const vault = resolve(found.root);
  const { userTs, text, docWritten, answered, docWrites, wake, stateChanges, commentWake, docReadBack } = lastTurn(t, pinnedChecklistIds(vault), registryBoards(vault).map((b) => b.id));
  let reason; try { reason = check({ text, userTs, vault, sessionId: input.session_id, docWritten, answered, docWrites, wake, stateChanges, commentWake, docReadBack }); } catch { return; }
  if (reason) process.stdout.write(JSON.stringify(stopVerdict(reason, found.via)));
}

if (process.argv[1]?.endsWith("needed-from-you-stop.mjs")) main();
