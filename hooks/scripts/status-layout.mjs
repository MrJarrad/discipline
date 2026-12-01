#!/usr/bin/env node
/* status-layout — the Status Board's layout plan (DISC-310, DISC-426). Reads a project's queue, backlog and brief goals from the vault plus an
   ArtifactData read of its board's `cards` (and `goals` with --goals-json) and prints lib/status-board.mjs's writes that bring the board in step.
   --set ROW=ready|yours|claude|done (repeatable, with --line ROW="<one plain line>" for done, claude and any row that is not an open ask) moves a card
   and writes its line. Status Docs retired 1 Dec 2026 (1.229.0): this script is board-only. Also exports parseGoLive (go-live file) and parseGoals
   (a brief's **Goals.** block) for go-live-tick, backlog-rank and status-board.
   Usage: node status-layout.mjs --vault <root> --projects PF,DISC --board-json <cards read|-> [--goals-json <goals read>] [--set ROW=state --line ROW=text] */
import { readFileSync } from "node:fs";
import { resolveVaultRoot } from "./lib/vault-root.mjs";
import { boardPlan, briefGoals, parseBoardRead } from "./lib/status-board.mjs";

export const displayName = (project) => { const n = String(project).replace(/^jhd-/, "").replace(/-/g, " "); return n.charAt(0).toUpperCase() + n.slice(1); };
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
  console.error("usage: status-layout --vault <root> --projects PF,DISC --board-json <ArtifactData cards read|-> [--goals-json <goals read>] [--set ROW=state --line ROW=text]"); process.exit(1);
}
if (process.argv[1]?.endsWith("status-layout.mjs")) main();
