#!/usr/bin/env node
/* needed-from-you — a project's open asks (queue rows and waiting-on-operator backlog rows), built by script so a
   thread can only ever read its own projects' rows; the board's cards and the coordinator's decision cards come from it
   (the `## Needed from you` reply block retired 1 Dec 2026) (backlog 166, operator
   2026-10-12: "other project items appearing in sessions where we aren't working
   on those projects ... things i've answered that come back").

   `--projects PF,HB` names the session's projects by row-ID prefix. For each
   prefix this opens that project's `*-queue.md` and `*-backlog.md` and nothing
   else, so another project's rows are never read, let alone printed. It prints:
     - every queue row that is not struck, in full, and
     - every backlog row whose status is `waiting on operator` and is not struck, plus any `idea` or `explored`
       row 30+ days past its Raised date (keep-or-drop offer)
       (open asks = queue plus backlog).
   A struck row, or a backlog row under ## Done, is never printed. A row whose
   prefix is not the file's own is refused, not shown. An unknown prefix, or no
   project at all, is a refusal.

   It also prints, above the block, an `## Upcoming` section (DISC-197): one
   link per session project to its backlog file on the vault's main branch,
   built from the vault's `origin` remote, so "what is coming" is a click away
   and never hand-built. `## Open asks` is the last section of the output.

   Usage: node needed-from-you.mjs --vault <root> --projects PF,HB [--short --new PF-9,PF-10]
   Exit 0 printed (even when "none") · 1 refused.                          */
import { resolveVaultRoot } from "./lib/vault-root.mjs";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { discoverFiles, tableRows } from "./lib/queue-ids.mjs";
import { isReleaseOnlyAsk } from "./lib/release-only-ask.mjs";
import { parseBacklog, parseStatus } from "./list-drift-check.mjs";
import { pinnedChecklistUrl } from "./lib/pinned-checklist.mjs";

/* DISC-178: a hand-typed "release?" row is never printed as an operator ask
   (ruling 2026-10-15-release-follows-merge). what = the row's first text cell. */
const releaseOnly = (line) => { const c = line.split("|").slice(1, -1).map((x) => x.trim()); return isReleaseOnlyAsk(c[1] || "", c.slice(2).join(" ")); };

export function neededFromYou(vault, prefixes) {
  const want = [...new Set(prefixes.map((p) => String(p).trim()).filter(Boolean))];
  if (!want.length) return { ok: false, reason: "name at least one project prefix (--projects PF,HB); there is no all-projects view" };
  const reg = discoverFiles(vault);
  const unknown = want.filter((p) => !reg.byPrefix.has(p));
  if (unknown.length) return { ok: false, reason: `unknown project prefix: ${unknown.join(", ")} (known: ${[...reg.byPrefix.keys()].sort().join(", ")})` };
  const head = (t) => { const l = t.split(/\r?\n/); const i = l.findIndex((x) => /^\|\s*#\s*\|/.test(x)); return i === -1 ? [] : [l[i], l[i + 1] || ""]; };
  const out = [];
  for (const prefix of want) {
    const e = reg.byPrefix.get(prefix);
    const queue = { head: [], rows: [], file: e.queue || null };
    const backlog = { head: [], rows: [], file: e.backlog || null };
    if (e.queue) {
      const qt = readFileSync(join(vault, e.queue), "utf8");
      queue.head = head(qt);
      for (const r of tableRows(qt)) {
        if (r.prefix !== prefix) return { ok: false, reason: `${e.queue} holds ${r.id}, which is not a ${prefix} row; run list-drift-check` };
        if (!r.struck && !releaseOnly(r.line)) queue.rows.push({ id: r.id, line: r.line });
      }
    }
    if (e.backlog) {
      const text = readFileSync(join(vault, e.backlog), "utf8");
      const lines = text.split(/\r?\n/);
      backlog.head = head(text);
      for (const r of parseBacklog(text)) {
        if (r.prefix !== prefix) return { ok: false, reason: `${e.backlog} holds ${r.id}, which is not a ${prefix} row; run list-drift-check` };
        const kind = parseStatus(r.status)?.kind;
        const staleIdea = (kind === "idea" || kind === "explored") && ideaAgeDays(r.cells?.[2]) >= IDEA_OFFER_DAYS;
        if (!r.struck && r.section !== "done" && (kind === "waiting" || staleIdea) && !releaseOnly(lines[r.lineIndex])) backlog.rows.push({ id: r.id, line: staleIdea ? lines[r.lineIndex].replace(/\s*\|\s*$/, ` (idea untouched ${IDEA_OFFER_DAYS}+ days: keep or drop) |`) : lines[r.lineIndex] });
      }
    }
    out.push({ prefix, project: e.project, queue, backlog });
  }
  return { ok: true, projects: out };
}

/* Idea lifecycle (2026-11-29): an idea (status `idea` or `explored`) stays off Needed from you until it has sat
   30 days since its Raised date; then it prints, tagged keep-or-drop, until the operator keeps or drops it. Promotion to `open` is the operator's go. */
const IDEA_OFFER_DAYS = 30;
const ideaAgeDays = (raised) => {
  const m = /\d{4}-\d{2}-\d{2}/.exec(raised || "");
  return m ? Math.floor((Date.now() - Date.parse(m[0])) / 864e5) : -1;
};

/* DISC-273 (operator 2026-11-08 s67: "always a sentence a bullets with a status"): a row whose item cell
   lists several items as `<br>- item — status` prints as one sentence, then one bullet per item. Returns
   the lines, or null for a single-item row (it keeps its table form). */
export function multiItemBlock(line) {
  const cells = line.split("|").slice(1, -1).map((x) => x.trim());
  const parts = (cells[1] || "").split("<br>");
  const first = parts.findIndex((x) => x.startsWith("- "));
  if (first < 1) return null;
  const items = []; let tail = "";
  for (const [i, x] of parts.slice(first).entries()) { if (x.startsWith("- ")) items.push(x); else { tail = parts.slice(first + i).filter(Boolean).join(" "); break; } }
  const rest = [tail, ...cells.slice(2)].filter(Boolean).join(" · ");
  return [`**${cells[0]}** — ${parts.slice(0, first).join(" ").trim()}`, ...items, ...(rest ? ["", rest] : []), ""];
}

const rowLines = (head, rows) => {
  const single = rows.filter((r) => !multiItemBlock(r.line));
  return [...(single.length ? [...head, ...single.map((r) => r.line), ""] : []), ...rows.flatMap((r) => multiItemBlock(r.line) || [])];
};

export function render(result) {
  const lines = ["## Open asks", ""];
  for (const p of result.projects) {
    lines.push(`### ${p.prefix} — ${p.project}`, "");
    if (!p.queue.rows.length && !p.backlog.rows.length) lines.push("Nothing needed from you.", "");
    if (p.queue.rows.length) lines.push(...rowLines(p.queue.head, p.queue.rows));
    if (p.backlog.rows.length) lines.push("Waiting on you (backlog):", "", ...rowLines(p.backlog.head, p.backlog.rows));
  }
  return lines.join("\n");
}

/* DISC-288 (operator s77: "so we don't need to keep filling up the thread"): the short form of the
   block — only the rows named in `newIds` (this turn's new asks) plus one line linking the pinned
   checklist, where every open row lives. No link (the vault has no pinned-checklist paragraph) ->
   the full block, so a status reply is never left without the queue. */
export function renderShort(result, newIds, url) {
  if (!url) return render(result);
  const want = new Set(newIds);
  const lines = ["## Open asks", ""];
  for (const p of result.projects) {
    const rows = [...p.queue.rows, ...p.backlog.rows].filter((r) => want.has(r.id));
    if (rows.length) lines.push(...rowLines(p.queue.head, rows));
  }
  lines.push(`Full list: [Status](${url})`);
  return lines.join("\n");
}

/* `https://github.com/<owner>/<repo>/blob/main` from the vault's origin remote
   (https or ssh, credentials and `.git` stripped), or null when it has none. */
export function vaultBlobBase(vault, run = (args) => execFileSync("git", ["-C", vault, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })) {
  let url;
  try { url = run(["remote", "get-url", "origin"]).trim(); } catch { return null; }
  const m = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(url);
  return m ? `https://github.com/${m[1]}/${m[2]}/blob/main` : null;
}

/* The `## Upcoming` section: one backlog link per project. Without a GitHub
   remote the vault-relative path is shown instead, and says why. */
export function renderUpcoming(result, base) {
  const rows = result.projects.filter((p) => p.backlog.file);
  if (!rows.length) return "";
  const lines = ["## Upcoming", ""];
  for (const p of rows) {
    const label = `${p.prefix} — ${p.project} backlog`;
    lines.push(base ? `- [${label}](${base}/${p.backlog.file.split("/").map(encodeURIComponent).join("/")})` : `- ${label}: \`${p.backlog.file}\` (the vault has no GitHub remote, so no link)`);
  }
  return lines.join("\n") + "\n";
}

function main() {
  const a = process.argv.slice(2);
  const get = (k) => { const i = a.indexOf(k); return i !== -1 ? a[i + 1] : undefined; };
  const vault = get("--vault");
  if (!vault) { console.error("usage: needed-from-you --vault <root> --projects PF,HB"); process.exit(1); }
  const root = resolveVaultRoot(vault);
  const r = neededFromYou(root, String(get("--projects") || "").split(","));
  if (!r.ok) { console.error(`needed-from-you: ${r.reason} (vault read: ${root})`); process.exit(1); }
  if (a.includes("--short")) {
    console.log(renderShort(r, String(get("--new") || "").split(",").map((x) => x.trim()).filter(Boolean), pinnedChecklistUrl(root)));
    return;
  }
  const up = renderUpcoming(r, vaultBlobBase(root));
  console.log(up ? `${up}\n${render(r)}` : render(r));
}

if (process.argv[1] && process.argv[1].endsWith("needed-from-you.mjs")) main();
