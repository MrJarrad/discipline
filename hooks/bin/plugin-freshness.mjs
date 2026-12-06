#!/usr/bin/env node
/* SessionStart + UserPromptSubmit: keep every session, a long-running coordinator above all, on the newest Discipline release.
   s79: a cloud container loaded 1.181.0 while main was 1.198.0 and nothing said so. 2026-12-03 (operator: "running coordinators in every
   project must stay on the latest plugin without me asking"): a coordinator is one long session that only wakes on messages, so the
   check runs on every wake too. DISC-457 (operator 2026-12-06: "i'm not sure that the coordinators are getting the updates as we
   thought"): a cloud coordinator gets the plugin through the account sync (~/.claude/plugins/synced/<org>_<user>/discipline~gN), not a
   marketplace install, so `claude plugin update` cannot run there; and the sync swaps that directory under the running coordinator on a
   worker restart, so the loaded version jumps while the conversation still carries the old skill text. Both went unannounced.

   What a session is told, and when (once per release it has not yet been told about; later wakes only repeat a short line while the
   running process is itself behind, so the pointer survives compaction):
     behind the release  -> the release's rules, found in this order: the running plugin directory, the marketplace cache, another
                            synced copy on disk, `claude plugin update` (marketplace installs; one attempt per release plus one retry
                            after 30 min), else GitHub raw at the release URL's base; plus what changed since the version this
                            conversation knew. Newer files win over loaded text; nothing restarts; the operator does nothing.
     swapped under it    -> the process is current but the conversation began on an older release: what changed, and load skills again.
     current             -> silent.
   Newest release: DISCIPLINE_LATEST_VERSION, else a 4 s fetch of DISCIPLINE_LATEST_URL (default: the repo's plugin.json), else the
   marketplace clone (offline fallback; it can be as stale as the cache). The network is asked at most every 10 minutes. Unreadable ->
   nothing claimed. Self-contained (node built-ins only) so the vault's .claude/settings.json can run a copy. Any error -> silent exit 0. */
import { spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CL = (...p) => join(homedir(), ".claude", ...p);
const MARKER = () => CL("plugin-stale.json");
const CHECKED = () => CL("plugin-freshness-check.json");
const LOADED = () => CL("plugin-loaded-by-session.json"); /* { sid: "x.y.z" }: the vault's older copy of this hook reads it too */
const TOLD = () => CL("plugin-told-by-session.json");
const GUARD = () => CL("plugin-update-attempt.json");
const CACHE = (v) => CL("plugins", "cache", "discipline", "discipline", v);
const LATEST_URL = () => process.env.DISCIPLINE_LATEST_URL || "https://raw.githubusercontent.com/MrJarrad/discipline/main/.claude-plugin/plugin.json";
const FIX = "claude plugin update discipline@discipline";
const WAKE_EVERY_MS = 6e5;
const now = () => Number(process.env.DISCIPLINE_NOW_MS) || Date.now();

const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return {}; } };
const writeJson = (p, j) => { try { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(j)); } catch {} };
const readVersion = (p) => readJson(p).version || null;
const dirVersion = (d) => readVersion(join(d, ".claude-plugin", "plugin.json"));
const older = (a, b) => { const [x, y] = [a, b].map((v) => String(v).split(".").map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false; };

/* Per conversation, keyed by session id: LOADED keeps, outside the plugin's hooks, the version installed_plugins.json said at first
   sight (a wake's own update changes that file under a running session); TOLD keeps `told` (the newest release this conversation has
   been pointed at), `src` (where its rules are) and `tried`/`triedAt` (a release whose rules could not be reached, retried after 10 min). */
let SID = "", TP = "", SRC = "";
const KEY = () => SID || "-";
const keep = (file, v) => { const j = readJson(file); delete j[KEY()]; writeJson(file, { ...Object.fromEntries(Object.entries(j).slice(-50)), [KEY()]: v }); };
const rec = () => readJson(TOLD())[KEY()] || {};

function installedVersion() {
  const j = readJson(CL("plugins", "installed_plugins.json"));
  const e = j.plugins?.["discipline@discipline"] ?? Object.entries(j.plugins ?? {}).find(([k]) => k.startsWith("discipline@"))?.[1];
  return (Array.isArray(e) ? e[0] : e)?.version || dirVersion(resolve(HERE, "..", ".."));
}
function loadedVersion() {
  if (process.env.CLAUDE_PLUGIN_ROOT) return dirVersion(process.env.CLAUDE_PLUGIN_ROOT);
  const seen = readJson(LOADED())[KEY()];
  if (typeof seen === "string") return seen;
  const v = installedVersion();
  if (v) keep(LOADED(), v);
  return v;
}

async function latestVersion() {
  if (process.env.DISCIPLINE_LATEST_VERSION) return process.env.DISCIPLINE_LATEST_VERSION;
  try {
    const r = await fetch(LATEST_URL(), { signal: AbortSignal.timeout(4000) });
    const v = r.ok ? (await r.json()).version || null : null;
    if (v) return v;
  } catch { /* offline: the clone below */ }
  return readVersion(CL("plugins", "marketplaces", "discipline", ".claude-plugin", "plugin.json"));
}

/* A directory on disk holding release `v` with its CHANGED.txt: the running plugin, the marketplace cache, or a synced copy. */
function onDisk(v) {
  const root = process.env.CLAUDE_PLUGIN_ROOT;
  const cands = [root, CACHE(v)];
  try { for (const u of readdirSync(CL("plugins", "synced"))) for (const d of readdirSync(CL("plugins", "synced", u))) if (d.startsWith("discipline")) cands.push(CL("plugins", "synced", u, d)); } catch {}
  return cands.find((d) => d && (d === CACHE(v) || dirVersion(d) === v) && existsSync(join(d, "CHANGED.txt"))) || null;
}

/* `claude plugin update` (marketplace installs only): once per release, one retry after 30 minutes. */
function update(latest) {
  const g = readJson(GUARD()), t = now();
  const seen = g.latest === latest ? g : { attempts: 0, at: 0 };
  if (process.env.DISCIPLINE_FRESHNESS_UPDATING || (g.latest === latest && (seen.attempts >= 2 || t - seen.at < 18e5))) return null;
  writeJson(GUARD(), { latest, at: t, attempts: (seen.attempts || 0) + 1 });
  const r = spawnSync("claude", ["plugin", "update", "discipline@discipline"], { stdio: "ignore", timeout: Number(process.env.DISCIPLINE_UPDATE_TIMEOUT_MS) || 40000, env: { ...process.env, DISCIPLINE_FRESHNESS_UPDATING: "1" } });
  return !r.error && r.status === 0 ? onDisk(latest) : null;
}

/* Where release `v` can be read: { at, changed } (a path or URL base, and its CHANGED.txt text), or null. */
async function source(v) {
  const d = onDisk(v) || update(v);
  if (d) { try { return { at: d, changed: readFileSync(join(d, "CHANGED.txt"), "utf8") }; } catch {} }
  const base = LATEST_URL().replace(/\/\.claude-plugin\/plugin\.json$/, "");
  try {
    const r = await fetch(`${base}/CHANGED.txt`, { signal: AbortSignal.timeout(4000) });
    const t = r.ok ? await r.text() : "";
    if (t.includes(`${v} — `)) return { at: base, changed: t };
  } catch {}
  return null;
}

/* CHANGED.txt entries after `from` up to `to`, newest first, each cut to its first 3 lines (<= 600 chars), the whole under 3500. */
function delta(from, to, src, withFrom = false) {
  const entries = src.changed.split(/\n(?=\d+\.\d+\.\d+ — )/).map((e) => ({ v: e.match(/^(\d+\.\d+\.\d+) — /)?.[1], e })).filter((x) => x.v && (withFrom ? !older(x.v, from) : older(from, x.v)) && !older(to, x.v)).sort((a, b) => (older(a.v, b.v) ? 1 : older(b.v, a.v) ? -1 : 0));
  let out = "", used = 0;
  for (const { e } of entries) {
    let t = e.trim().split("\n").slice(0, 3).join("\n");
    if (t.length > 600) t = `${t.slice(0, 597)}...`;
    if (out.length + t.length > 3500) break;
    out += `${t}\n\n`; used++;
  }
  return out ? `\nWhat changed since ${from} (${used} of ${entries.length} release notes, newest first; each cut to its first lines, full text: ${src.at}/CHANGED.txt):\n${out.trim()}` : "";
}

/* DISC-298 (s81): a cloud container restored from an image whose setup script ran once, at build; older than a day is the proof. */
function imageNote() {
  try {
    const m = statSync(CL("environment-manager", "setup-script-output")).mtime;
    if (Date.now() - m.getTime() < 864e5) return "";
    return ` The environment's setup script last ran ${m.toISOString().slice(0, 10)}: this container is a cached image, so the script's plugin update did not run this session. The parent's fix is the setup-script refresh line, proposed after each release (RELEASE-PATH § After a discipline release); if it was bumped for this release and this still appears, say so in one status line.`;
  } catch { return ""; }
}
const read = (at) => `read ${at}/doer-rules.md and ${at}/skills/routing/references/HARD-RULES.md${/^https?:/.test(at) ? " (fetch them: the newest files on GitHub's main branch)" : ""}, and take any skill from ${at}/skills/<name>/SKILL.md rather than an older copy`;
const behind = (loaded, latest, at) => at
  ? `PLUGIN STALE: discipline ${loaded} is loaded but ${latest} is released. Before acting, ${read(at)}; where they differ from the loaded text, the newer files win. No restart is needed and the operator does nothing. Vault rulings win over the loaded output style.${imageNote()}`
  : `PLUGIN STALE: discipline ${loaded} is loaded but ${latest} is released, and neither \`${FIX}\` nor GitHub could be reached from here, so the ${latest} rules are not readable in this session. Vault rulings win over the loaded output style; if the operator asks about the version, say this in one line.${imageNote()}`;
const swapped = (label, loaded, at) => `DISCIPLINE UPDATED: this conversation began on ${label} and ${loaded} is now loaded (the plugin files were refreshed under the running session). Skill and rule text read earlier in this conversation is from ${label}: load a skill again with the Skill tool before relying on it, and ${read(at)} now. Nothing restarts and the operator does nothing.`;

/* DISC-459: the first time this hook meets a conversation (no record, or one an earlier copy left without telling anything), an older
   hook may have run in it: the 1.237.0 hook kept no record, so 1.238.0 took the loaded version as the start and stayed silent while
   the coordinator kept repeating 1.237.0's "next time I'm restarted". The plugin was swapped under the conversation only if the
   conversation's first entry is older than the loaded plugin's files; then the transcript says what it last knew: the latest version
   a hook message named as loaded, or a skill read from a versioned path. Tool output is never read (it can quote anything).
   Streamed line by line, so any size of transcript is read once. Returns { swap, v }: swap = the plugin arrived after the conversation
   began; v = the version it last knew, or null. */
const VERSION = /discipline (\d+\.\d+\.\d+) is loaded|(\d+\.\d+\.\d+) is now loaded|\/discipline\/(\d+\.\d+\.\d+)\/skills\//g;
/* When the loaded plugin's files were written here. The account sync stamps every file's mtime 1980-01-01, so the change time (set by
   the write itself; no stamp can move it) of the plugin folder and of plugin.json counts as well. */
function arrived() {
  const root = process.env.CLAUDE_PLUGIN_ROOT;
  if (!root) return null;
  let at = 0;
  for (const p of [root, join(root, ".claude-plugin"), join(root, ".claude-plugin", "plugin.json")]) { try { const st = statSync(p); at = Math.max(at, st.mtimeMs, st.ctimeMs); } catch {} }
  return at || null;
}
async function origin() {
  const at = arrived();
  if (!TP || !at || !existsSync(TP)) return { swap: false, v: null, read: false };
  let first = null, prior = false, v = null;
  try {
    for await (const line of createInterface({ input: createReadStream(TP, "utf8"), crlfDelay: Infinity })) {
      if (!line) continue;
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (!first && e.timestamp) { first = Date.parse(e.timestamp); if (!(first < at)) return { swap: false, v: null, read: true }; }
      if (e.type === "assistant") prior = true;
      const a = e.attachment;
      const texts = a?.type === "hook_additional_context" ? [].concat(a.content || []) : a?.type === "hook_success" ? [a.stdout || ""]
        : e.type === "user" && Array.isArray(e.message?.content) ? e.message.content.filter((b) => b?.type === "text" && /^Base directory for this skill: /.test(b.text || "")).map((b) => b.text.split("\n")[0])
        : e.type === "user" && /^Base directory for this skill: /.test(String(e.message?.content || "")) ? [String(e.message.content).split("\n")[0]] : [];
      for (const t of texts) for (const m of String(t).matchAll(VERSION)) v = m[1] || m[2] || m[3];
    }
  } catch { return { swap: false, v: null, read: false }; }
  return { swap: prior && !!first && first < at, v, read: true };
}

async function check(event, latest) {
  const r = rec(), loaded = loadedVersion();
  if (!loaded) return;
  const first = !r.src && !r.known, o = first ? await origin() : { swap: false, v: null, read: true };
  /* No transcript on disk (a cloud coordinator keeps none in its container): a record an earlier copy left without telling anything
     means the conversation ran before this copy, from that release or earlier; no record at all on a resume or compaction means a
     pre-1.238.0 hook ran it. */
  const legacy = first && !o.read && !!r.told, resumed = first && !o.read && !r.told && /^(resume|compact)$/.test(SRC);
  const unknown = (o.swap && !o.v) || resumed;
  const told = (o.swap && o.v && older(o.v, loaded) ? o.v : r.told) || loaded, stale = !!latest && older(loaded, latest), target = stale ? latest : loaded;
  if (!stale) rmSync(MARKER(), { force: true });
  else writeJson(MARKER(), { loaded, latest, checkedAt: now() });
  let ctx = "", next = { told, src: r.src, known: true };
  if (unknown && !stale && !older(told, target)) {
    const src = await source(loaded);
    ctx = swapped("an earlier discipline release", loaded, src?.at || process.env.CLAUDE_PLUGIN_ROOT || CACHE(loaded));
    next = { told: loaded, src: src?.at, known: true };
  } else if (older(told, target)) {
    const recent = r.tried === target && now() - (r.triedAt || 0) < WAKE_EVERY_MS;
    const src = recent ? null : await source(target);
    ctx = stale ? behind(loaded, target, src?.at) : src ? swapped(`discipline ${told}${legacy ? " or earlier" : ""}`, loaded, src.at) : "";
    if (src) { ctx += delta(told, target, src, legacy); next = { told: target, src: src.at, known: true }; }
    else next = { ...next, tried: target, triedAt: recent ? r.triedAt : now() };
  } else if (stale) ctx = behind(loaded, target, r.src || onDisk(target));
  keep(TOLD(), next);
  if (ctx) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: ctx } }));
}

async function start() {
  const latest = await latestVersion();
  writeJson(CHECKED(), { at: now(), latest });
  await check("SessionStart", latest);
}
async function wake() {
  const c = readJson(CHECKED());
  let latest = c.latest;
  if (!(now() - (c.at || 0) < WAKE_EVERY_MS)) { latest = await latestVersion(); writeJson(CHECKED(), { at: now(), latest }); }
  await check("UserPromptSubmit", latest);
}

if (process.argv[1]?.endsWith("plugin-freshness.mjs")) {
  try { try { const i = JSON.parse(readFileSync(0, "utf8")); SID = String(i.session_id || ""); TP = String(i.transcript_path || ""); SRC = String(i.source || ""); } catch {} if (process.argv[2] === "start") await start(); else if (process.argv[2] === "wake") await wake(); } catch { /* silent */ }
}
