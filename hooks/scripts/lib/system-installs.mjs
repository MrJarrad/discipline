/* system-installs — DISC-519. Which files a design-system registry wrote, proven by the install itself, never by a line a
   thread writes. Jarrad's pick, 14 Dec 2026: "Release 516/517, rebuild 519", the check returning "with installed files proven
   against Pro's own source". Four review rounds leaked through the self-written `system: installed <item>` comment (a bare line
   relabelled any file; item names matched folder names and substrings; any real row could be cited), so the comment is gone.

   A file is the system's own when the repo's install ledger, `.discipline/system-installs.json` beside its components.json,
   records it: { files: { "<path from that folder>": { items, sha256, via, at } } }. Only the system-install-record hook writes
   entries, at one of two events:
     add   a `shadcn add` that succeeded: every code file the command created or changed (the hook lists the tree before and
           after), with the hash of what the CLI wrote;
     view  a `shadcn view <item>` that succeeded: each file already in the repo whose code matches the item's real source in
           that output (import paths, a "use client" line and whitespace aside), for a block installed before this rule.
   The hook keeps its own copy of each entry in ~/.claude/system-installs-state.json, with the tool call that made it. An entry
   is trusted when it is committed (HEAD's ledger holds it; the commit gate checked it then) or when the hook's copy matches;
   the commit gate refuses a staged entry that has neither the hook's copy nor, in the same thread, the tool call behind it.
   An installed file edited later is judged on what the edits add over what the registry wrote (from git history or the
   hook's copy of the text). */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { spawnSync } from "node:child_process";
import { dirname, join, relative, sep } from "node:path";

export const LEDGER = ".discipline/system-installs.json";
export const LEDGER_RE = /(^|\/)\.discipline\/system-installs\.json$/;
export const sha = (text) => createHash("sha256").update(String(text ?? "")).digest("hex");
const slash = (p) => p.split(sep).join("/");
/* The hook's copy is keyed by the folder's real path, so a symlinked checkout reads the same entries. */
export const key = (root) => { try { return realpathSync(root); } catch { return root; } };

export const STATE = () => process.env.DISCIPLINE_INSTALLS_STATE || join(homedir(), ".claude", "system-installs-state.json");
const TEXTS = () => join(dirname(STATE()), "system-installs");

const parse = (t) => { try { const j = JSON.parse(t); return j && typeof j === "object" ? j : null; } catch { return null; } };
export const ledgerFiles = (text) => { const f = parse(text)?.files; return f && typeof f === "object" ? f : {}; };

export function readState() { return parse((() => { try { return readFileSync(STATE(), "utf8"); } catch { return ""; } })()) || {}; }
/* Applies change(state) to the file as it is now, atomically, so two hooks never drop each other's entries. */
export function updateState(change) {
  const next = change(readState());
  mkdirSync(dirname(STATE()), { recursive: true });
  const tmp = `${STATE()}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(next));
  renameSync(tmp, STATE());
  return next;
}

const SKIP_DIR = /^(node_modules|dist|build|out|coverage|\.next|\.git|\.turbo|\.svelte-kit)$/;
const CODE = /\.(tsx|ts|jsx|js|mjs|cjs|vue|svelte|astro|css|json)$/;
/* Every code file under a folder: { "<path from it>": "<mtime>:<size>" }, for telling what a command wrote. */
export function snapshot(root) {
  const out = {};
  const walk = (d, n) => {
    if (n > 14) return;
    let es = [];
    try { es = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      if (SKIP_DIR.test(e.name)) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p, n + 1);
      else if (CODE.test(e.name) && !LEDGER_RE.test(slash(relative(root, p)))) { try { const s = statSync(p); out[slash(relative(root, p))] = `${s.mtimeMs}:${s.size}`; } catch {} }
    }
  };
  walk(root, 0);
  return out;
}
/* The files a command created or changed, between two snapshots. */
export const written = (before, after) => Object.keys(after).filter((k) => before[k] !== after[k]);

/* Code with what the CLI rewrites taken out: import and export-from paths (it maps the registry's aliases to the repo's), a
   "use client" line (dropped for non-RSC apps), semicolons and whitespace. */
export const normalise = (t) => String(t || "")
  .replace(/^\s*["']use client["'];?\s*$/m, "")
  .replace(/(\bfrom\s*|\bimport\s*\(?\s*)(["'])[^"']*\2/g, "$1''")
  .replace(/;/g, "")
  .replace(/\s+/g, " ")
  .trim();

/* The registry items a `shadcn view` printed: [{ name, files: [{ path, target, content }] }] (stdout may carry a banner). */
export function viewItems(stdout) {
  const s = String(stdout || "");
  for (let i = s.search(/[\[{]/); i >= 0 && i < s.length; i = s.slice(i + 1).search(/[\[{]/) < 0 ? -1 : i + 1 + s.slice(i + 1).search(/[\[{]/)) {
    const j = parse(s.slice(i));
    if (j) return (Array.isArray(j) ? j : [j]).filter((x) => x && Array.isArray(x.files));
  }
  return [];
}

/* Writes entries into a folder's ledger (merging), and returns the full set written. */
export function writeLedger(root, entries) {
  const file = join(root, LEDGER);
  const cur = (() => { try { return readFileSync(file, "utf8"); } catch { return ""; } })();
  const files = { ...ledgerFiles(cur), ...entries };
  const sorted = Object.fromEntries(Object.keys(files).sort().map((k) => [k, files[k]]));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ note: "Written by Discipline's system-install-record hook at a real `shadcn add` or a `shadcn view` match; never by hand (DISC-519).", files: sorted }, null, 2)}\n`);
  return sorted;
}

/* Records what one install wrote: the ledger of each file's own design-system folder, the hook's copy and the text. */
export function record(found, meta) {
  const byRoot = new Map();
  for (const { root, rel, text, items, via } of found) {
    const entry = { items, sha256: sha(text), via, at: meta.at };
    if (!byRoot.has(root)) byRoot.set(root, {});
    byRoot.get(root)[rel] = entry;
    try { mkdirSync(TEXTS(), { recursive: true }); writeFileSync(join(TEXTS(), `${entry.sha256}.txt`), text); } catch {}
  }
  for (const [root, entries] of byRoot) writeLedger(root, entries);
  updateState((s) => {
    const installs = { ...(s.installs || {}) };
    for (const [root, entries] of byRoot) {
      const k = key(root);
      installs[k] = { ...(installs[k] || {}) };
      for (const [rel, e] of Object.entries(entries)) installs[k][rel] = { ...e, session: meta.session, toolUseId: meta.toolUseId };
    }
    return { ...s, installs };
  });
  return byRoot;
}

const git = (cwd, args) => spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const trusted = new Map();
/* The ledger entries of a design-system folder that are trusted: committed at HEAD, or matching the hook's copy. A working-tree
   entry nobody can account for (written through a shell) counts for nothing. Read once per process. */
export function installs(root) {
  if (trusted.has(root)) return trusted.get(root);
  const out = new Map();
  let work = "";
  try { work = readFileSync(join(root, LEDGER), "utf8"); } catch {}
  if (work) {
    const head = git(root, ["show", `HEAD:./${LEDGER}`]);
    const committed = head.status === 0 ? ledgerFiles(head.stdout) : {};
    const mine = readState().installs?.[key(root)] || {};
    for (const [rel, e] of Object.entries(ledgerFiles(work)))
      if (e && typeof e.sha256 === "string" && (committed[rel]?.sha256 === e.sha256 || mine[rel]?.sha256 === e.sha256)) out.set(rel, e);
  }
  trusted.set(root, out);
  return out;
}
export const forget = () => trusted.clear(); // tests

/* What the registry wrote for an installed file: the text git holds at that hash in its history, or the hook's copy. */
export function installedText(root, rel, entry) {
  const log = git(root, ["log", "--format=%H", "-n", "40", "--", rel]);
  for (const c of log.status === 0 ? log.stdout.split("\n").filter(Boolean) : []) {
    const t = git(root, ["show", `${c}:./${rel}`]);
    if (t.status === 0 && sha(t.stdout) === entry.sha256) return t.stdout;
  }
  try { const t = readFileSync(join(TEXTS(), `${entry.sha256}.txt`), "utf8"); if (sha(t) === entry.sha256) return t; } catch {}
  return null;
}

/* Problems with the ledger entries a commit adds or changes: each needs the hook's copy at the same hash, and, when the hook
   recorded it in this same thread, the tool call behind it (a real `shadcn add` or `shadcn view` that did not fail). */
export function ledgerProblems(root, path, before, after, { session = "", calls = null } = {}) {
  const was = ledgerFiles(before), now = ledgerFiles(after), mine = readState().installs?.[key(root)] || {};
  const out = [];
  for (const [rel, e] of Object.entries(now)) {
    if (JSON.stringify(was[rel]) === JSON.stringify(e)) continue;
    const h = mine[rel];
    if (!h || h.sha256 !== e?.sha256) { out.push(`${path} records ${rel}, which no install recorded on this machine: entries are written only by the install hook at a real \`shadcn add\`, or at \`shadcn view <item>\` matching the file to the item's source`); continue; }
    if (calls && session && h.session === session && !calls().some((c) => c.id === h.toolUseId && c.name === "Bash" && !c.failed && /\bshadcn(@[\w.-]+)?\s+(add|view)\b/.test(String(c.input?.command || ""))))
      out.push(`${path} records ${rel} from a tool call this thread never made`);
  }
  return out;
}

