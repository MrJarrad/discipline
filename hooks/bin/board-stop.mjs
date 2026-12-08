#!/usr/bin/env node
/* Stop — DISC-465 (operator 8 Dec, a project's coordinator answering "are the goals and board up to date?" with "No, the board was last
   updated on 29 Nov"; "issue with board maintenance"). The rule "a turn that changes a row rewrites its card" was enforced by
   needed-from-you-stop.mjs, which 1.222.0 taught to read Status Boards; 1.228.0 deleted that hook with the session machinery the same day,
   and the board check (lib/status-board.mjs boardLayoutIssue) was left with no caller. From then on board upkeep was prose only: on 8 Dec
   the Portfolio board lacked three open rows and kept a closed one open, and the Discipline board kept a released row in progress.
   This hook gives the check its caller back, keyed on what a thread does, never on its wording:
     a row change this turn  an Edit/Write/MultiEdit of `projects/<p>/<p>-backlog.md` or `-queue.md`; a Bash row script (`row-add.mjs`
                             --prefix, `thread-end.mjs` --id); a Bash command naming one of those files whose modification time is at
                             or after the turn's start (review #335 A2: a grep piped to tee or a copy out is a read, so the file's
                             own clock decides, never the command's wording);
     its board               the registry row (fleet/status-board-registry.md) whose Holds column names the row's prefix;
     the read-back           a db_list / db_query (or ArtifactData list/query) of that board's `cards` after the turn's last row change,
                             addressed by its artifact id or by its slug (the UUID db_list reports; the registry carries both),
                             inline or saved to a file (as_file), judged by boardLayoutIssue for the changed prefixes;
     misplaced cards         a card on that board whose prefix another registry board holds (operator 8 Dec: cards "being moved to
                             different boards from the portfolio board, I'm not sure if they're going to the best board"): the row's
                             prefix decides the board, so a card moved by hand is named until it goes back or its row moves.
   No read-back, or one the plan still wants writes for, holds the turn once with the exact steps. Silent when nothing changed rows, when the
   prefix has no board (board-missing.mjs owns that), when no vault can be found, or on any read or parse error. Held at most once
   (stop_hook_active -> allow). Blocks in the cloud too, like plan-stop: every thread runs there. */
import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { resolveVault } from "../scripts/lib/resolve-vault.mjs";
import { discoverFiles } from "../scripts/lib/queue-ids.mjs";
import { boardLayoutIssue, parseBoardRead, registryBoards } from "../scripts/lib/status-board.mjs";

const ROW_FILE = /(?:^|[\s'"=])((?:\/[^\s'"]*?)?)\/?projects\/([a-z0-9-]+)\/\2-(?:backlog|queue)\.md\b/;
const ROW_FILES = new RegExp(ROW_FILE.source, "g");
const FILE_TOOL = /^(Edit|Write|MultiEdit)$/;
const READ_TOOL = /(?:^|__)(?:db_list|db_query|ArtifactData)$/;
const blocks = (c) => (Array.isArray(c) ? c : []);
const textOf = (c) => (typeof c === "string" ? c : blocks(c).map((b) => (typeof b?.text === "string" ? b.text : typeof b?.content === "string" ? b.content : "")).join("\n"));
const isVault = (d) => !!d && existsSync(join(d, "projects"));
const flag = (cmd, name) => new RegExp(`--${name}[=\\s]+['"]?([^\\s'"]+)`).exec(cmd)?.[1];

/* This turn's row changes ({ pos, vault, folder?, prefix? }) and cards reads ({ pos, slug, text }). */
export function readTurn(text) {
  let pos = 0, changes = [], reads = [], since = null;
  const pending = new Map();
  for (const raw of String(text).split("\n")) {
    if (!raw) continue;
    let e; try { e = JSON.parse(raw); } catch { continue; }
    pos++;
    const c = e.message?.content;
    if (e.type === "user" && !e.isMeta && !blocks(c).some((b) => b?.type === "tool_result")) { changes = []; reads = []; pending.clear(); since = Date.parse(e.timestamp) || null; continue; }
    if (e.type === "user") {
      for (const b of blocks(c)) if (b?.type === "tool_result" && pending.has(b.tool_use_id)) { const r = pending.get(b.tool_use_id); pending.delete(b.tool_use_id); reads.push({ ...r, pos, text: textOf(b.content) }); }
      continue;
    }
    if (e.type !== "assistant") continue;
    for (const b of blocks(c)) {
      if (b?.type !== "tool_use") continue;
      const n = b.name || "", inp = b.input || {};
      if (FILE_TOOL.test(n)) {
        const m = ROW_FILE.exec(` ${inp.file_path || ""}`);
        if (m) changes.push({ pos, vault: m[1] || null, folder: m[2] });
      } else if (n === "Bash") {
        const cmd = String(inp.command || ""), cd = /(?:^|&&|;)\s*cd\s+['"]?([^\s'"&;]+)/.exec(cmd)?.[1], v = flag(cmd, "vault");
        if (/\brow-add\.mjs\b/.test(cmd) && flag(cmd, "prefix")) changes.push({ pos, vault: v ?? cd ?? null, prefix: flag(cmd, "prefix") });
        else if (/\bthread-end\.mjs\b/.test(cmd) && /^[A-Z]{2,4}-/.test(flag(cmd, "id") || "")) changes.push({ pos, vault: v ?? cd ?? null, prefix: flag(cmd, "id").split("-")[0] });
        else for (const m of ` ${cmd}`.matchAll(ROW_FILES)) {
          const root = m[1] || v || cd || null, file = root ? join(root, "projects", m[2], m[0].trim().replace(/^['"=]/, "").split("/").pop()) : null;
          changes.push({ pos, vault: root, folder: m[2], file });
        }
      } else if (READ_TOOL.test(n) && inp.collection === "cards" && (!/ArtifactData$/.test(n) || /^(list|query)$/.test(inp.action || "list"))) {
        pending.set(b.id, { slug: String(inp.slug || inp.url || "") });
      }
    }
  }
  return { changes, reads, since };
}

/* The cards a read returned: inline, or from the file an as_file read saved to. */
function cardsOf(text) {
  const saved = /saved to (\/\S+)/.exec(text)?.[1];
  const body = saved && existsSync(saved) ? readFileSync(saved, "utf8") : text;
  return parseBoardRead(body.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("{")).join("\n")).cards;
}

/* A shell-named row file counts only when it changed this turn; with no turn time, or a path that cannot be read, it does not. */
const changedSince = (file, since) => { try { return since != null && isAbsolute(file) && statSync(file).mtimeMs >= since; } catch { return false; } };

export function check({ changes: all, reads, since = null }, { fallbackVault = resolveVault()?.root ?? null } = {}) {
  const changes = all.filter((ch) => !("file" in ch) || (ch.file && changedSince(ch.file, since)));
  if (!changes.length) return null;
  const reasons = [];
  const byBoard = new Map();
  for (const ch of changes) {
    const vault = isVault(ch.vault) ? ch.vault : fallbackVault;
    if (!isVault(vault)) continue;
    const prefix = ch.prefix ?? [...discoverFiles(vault).byPrefix].find(([, e]) => e.project === ch.folder)?.[0];
    const board = prefix && registryBoards(vault).find((b) => b.prefixes.includes(prefix));
    if (!board) continue;
    const k = board.id, at = byBoard.get(k) ?? { board, vault, prefixes: new Set(), last: 0 };
    at.prefixes.add(prefix); at.last = Math.max(at.last, ch.pos); at.vault = vault; byBoard.set(k, at);
  }
  for (const { board, vault, prefixes, last } of byBoard.values()) {
    const px = [...prefixes].join(",");
    const read = reads.filter((r) => r.pos > last && (r.slug.includes(board.id) || (board.slug && r.slug.includes(board.slug)))).at(-1);
    const steps = `list the board's cards (db_list, slug ${board.url}, collection cards, limit 1000), run \`node <plugin>/hooks/scripts/status-layout.mjs --vault ${vault} --projects ${px} --board-json <that read>\`, send each of its \`batches\` as one db_write call, then list the cards again`;
    if (!read) { reasons.push(`this turn changed ${px} rows and did not read the ${board.project} board back after it (${board.url}). Before ending: ${steps}.`); continue; }
    const cards = cardsOf(read.text);
    const issue = boardLayoutIssue({ vault, cards, prefixes: [...prefixes] });
    if (issue) reasons.push(`the ${board.project} board (${board.url}) is not in step with this turn's ${px} rows: ${issue.replace(/^Stop check \(DISC-426\): /, "")}`);
    /* A card whose prefix another board holds is misplaced: the row's prefix decides the board, so a card moved by hand is moved back, or its row moves to the owning project's backlog (a new id there) first. */
    const boards = registryBoards(vault), stray = [];
    for (const c of cards) {
      const p = /^([A-Z]{2,4})-/.exec(c.id)?.[1], home = p && !board.prefixes.includes(p) && boards.find((b) => b.id !== board.id && b.prefixes.includes(p));
      if (home) stray.push(`${c.id} belongs on the ${home.project} board (${home.url})`);
    }
    if (stray.length) reasons.push(`the ${board.project} board shows cards whose rows another board holds (registry Holds column): ${stray.join("; ")}. Move each card to its board (db_write set there, delete here, keeping its body and comments), or, if it really is this project's work, move its row to this project's backlog first; the row, not the card, decides the board.`);
  }
  return reasons.length ? `Stop check (DISC-465, Status Board same turn): ${reasons.join(" ")} The card is the status Jarrad reads; this check holds the turn once.` : null;
}

function main() {
  let input; try { input = JSON.parse(readFileSync(0, "utf8")); } catch { return; }
  if (input.stop_hook_active || !input.transcript_path) return;
  let reason; try { reason = check(readTurn(readFileSync(input.transcript_path, "utf8"))); } catch { return; }
  if (reason) process.stdout.write(JSON.stringify({ decision: "block", reason }));
}

if (process.argv[1]?.endsWith("board-stop.mjs")) main();
