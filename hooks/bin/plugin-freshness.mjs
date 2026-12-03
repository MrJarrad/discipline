#!/usr/bin/env node
/* SessionStart + UserPromptSubmit — s79: the cloud container loaded plugin 1.181.0 while main was 1.198.0, so every newer rule and hook was
   missing and nothing said so. This makes staleness loud:
     start  compares the loaded plugin version with the newest release and, when older, writes ~/.claude/plugin-stale.json
            and prints a warning (additionalContext) with the exact update commands; current -> removes the marker.
            DISC-342 (operator s95): the Claude app has no /reload-plugins, so nothing here asks the operator for a reload;
            the next fresh session picks the release up.
   The newest release comes from DISCIPLINE_LATEST_VERSION, else a 4 s fetch of the repo's plugin.json
   (DISCIPLINE_LATEST_URL overrides), else the marketplace clone on disk: the clone can be as stale as the cache (the s79
   case), so it is only the offline fallback. Unreadable -> silent, nothing claimed.
   SELF-HEAL (operator 2026-11-29: "we can't force coordinators to load the most up to date versions of the plugin"): when stale and
   the newest release is not yet on disk, start runs `claude plugin update discipline@discipline` itself (child process, 40 s,
   DISCIPLINE_FRESHNESS_UPDATING guards recursion, one attempt per latest version plus one retry after 30 min), then injects the CHANGED.txt entries newer than
   the loaded version and the on-disk path of the release's doer-rules.md and HARD-RULES.md. No restart is needed or asked: the loaded
   copy is only the session's default; these rules are markdown the session reads on demand, so the files it reads from the newer
   directory take effect the moment it reads them, and the injected text says the newer files win. The full delta is injected once
   per latest version (marker field `injected`); later wakes get the short line, which still names the path (compaction safe).
   WAKE (operator 2026-12-03, "running coordinators in every project must stay on the latest plugin without me asking"): a
   coordinator is one long session that only wakes on messages, so a SessionStart-only check froze it at the release current when it
   started (Portfolio sat on 1.231.0 while 1.233.0 shipped). No tool replaces a running session, and none is needed: `wake` runs on
   every UserPromptSubmit, re-reads the newest release at most every 10 minutes, and when the session is behind runs the same self-heal
   and injects the delta (once per latest version) plus the short line naming the path, so the session reads the newer rules itself.
   Silent when current. Sessions that started before this hook shipped lack it until they next start fresh.
   SELF-CONTAINED (node built-ins only): a stale cache loads none of this plugin's hooks, so the vault's own
   .claude/settings.json runs a copy of this file for SessionStart. Any error -> silent exit 0.            */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MARKER = () => join(homedir(), ".claude", "plugin-stale.json");
const DEFAULT_URL = "https://raw.githubusercontent.com/MrJarrad/discipline/main/.claude-plugin/plugin.json";
const FIX = "claude plugin update discipline@discipline (puts the release on disk; the next fresh session picks it up)";

const readVersion = (p) => { try { return JSON.parse(readFileSync(p, "utf8")).version || null; } catch { return null; } };
/* The loaded plugin: CLAUDE_PLUGIN_ROOT inside the plugin's own hooks; from the vault's settings.json there is none, so the
   version installed_plugins.json records for discipline@discipline (the cache a session loads), else this file's own plugin. */
let SID = "";
const SESSIONS = () => join(homedir(), ".claude", "plugin-loaded-by-session.json");
/* No CLAUDE_PLUGIN_ROOT: installed_plugins.json says what is installed, which a wake's own `plugin update` changes under a running
   session, so the first version seen for a session id is remembered and stays that session's loaded version. */
function loadedVersion() {
  const v = loadedVersionRaw();
  if (!SID || process.env.CLAUDE_PLUGIN_ROOT || !v) return v;
  const j = readJson(SESSIONS());
  if (j[SID]) return j[SID];
  try { mkdirSync(dirname(SESSIONS()), { recursive: true }); writeFileSync(SESSIONS(), JSON.stringify({ ...Object.fromEntries(Object.entries(j).slice(-50)), [SID]: v })); } catch {}
  return v;
}
function loadedVersionRaw() {
  if (process.env.CLAUDE_PLUGIN_ROOT) return readVersion(join(process.env.CLAUDE_PLUGIN_ROOT, ".claude-plugin", "plugin.json"));
  try {
    const j = JSON.parse(readFileSync(join(homedir(), ".claude", "plugins", "installed_plugins.json"), "utf8"));
    const e = j.plugins?.["discipline@discipline"] ?? Object.entries(j.plugins ?? {}).find(([k]) => k.startsWith("discipline@"))?.[1];
    const v = (Array.isArray(e) ? e[0] : e)?.version;
    if (v) return v;
  } catch { /* fall through */ }
  return readVersion(join(resolve(HERE, "..", ".."), ".claude-plugin", "plugin.json"));
}
const older = (a, b) => { const [x, y] = [a, b].map((v) => String(v).split(".").map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false; };

async function latestVersion() {
  if (process.env.DISCIPLINE_LATEST_VERSION) return process.env.DISCIPLINE_LATEST_VERSION;
  try {
    const r = await fetch(process.env.DISCIPLINE_LATEST_URL || DEFAULT_URL, { signal: AbortSignal.timeout(4000) });
    const v = r.ok ? (await r.json()).version || null : null;
    if (v) return v;
  } catch { /* offline: the clone below */ }
  return readVersion(join(homedir(), ".claude", "plugins", "marketplaces", "discipline", ".claude-plugin", "plugin.json"));
}

/* DISC-298 (s81): a cloud container is restored from an image whose setup script ran once, at build. Its output file's date
   is the proof: older than a day means the script's `plugin update` did not run for this session. */
function imageNote() {
  try {
    const m = statSync(join(homedir(), ".claude", "environment-manager", "setup-script-output")).mtime;
    if (Date.now() - m.getTime() < 864e5) return "";
    return ` The environment's setup script last ran ${m.toISOString().slice(0, 10)}: this container is a cached image, so the script's plugin update did not run this session. The parent's fix is the setup-script refresh line, proposed after each release (RELEASE-PATH § After a discipline release); if it was bumped for this release and this still appears, say so in one status line.`;
  } catch { return ""; }
}
const message = (loaded, latest, path) => path
  ? `PLUGIN STALE: discipline ${loaded} is loaded but ${latest} is released; the update is already on disk at ${path}. Before acting, read ${path}/doer-rules.md and ${path}/skills/routing/references/HARD-RULES.md; where they differ from the loaded text, the newer files win. No restart is needed and the operator does nothing. Until then vault rulings win over the loaded style: where a ruling and this session's output style disagree, follow the ruling.${imageNote()}`
  : `PLUGIN STALE: discipline ${loaded} is loaded but ${latest} is released, so rules and hooks added since ${loaded} (the pinned-checklist status rules among them) are not running in this session. Run: ${FIX}. This session keeps the loaded rules and the operator does nothing: the next fresh session picks up ${latest}. Until then vault rulings win over the loaded style: where a ruling and this session's output style disagree, follow the ruling.${imageNote()}`;

const CACHE = (v) => join(homedir(), ".claude", "plugins", "cache", "discipline", "discipline", v);
const GUARD = () => join(homedir(), ".claude", "plugin-update-attempt.json");
const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return {}; } };

/* Put the newest release on disk once per latest version; every failure leaves the stale line to carry the fix command. */
function ensureOnDisk(latest) {
  if (existsSync(join(CACHE(latest), "CHANGED.txt"))) return true;
  /* one attempt per latest version, plus one retry after 30 minutes while the dir is still absent (DISCIPLINE_NOW_MS = test clock) */
  const g = readJson(GUARD()), now = Number(process.env.DISCIPLINE_NOW_MS) || Date.now();
  const seen = g.latest === latest ? g : { attempts: 0, at: 0 };
  if (process.env.DISCIPLINE_FRESHNESS_UPDATING || (g.latest === latest && (seen.attempts >= 2 || now - seen.at < 18e5))) return false;
  try { mkdirSync(dirname(GUARD()), { recursive: true }); writeFileSync(GUARD(), JSON.stringify({ latest, at: now, attempts: (seen.attempts || 0) + 1 })); } catch { return false; }
  const r = spawnSync("claude", ["plugin", "update", "discipline@discipline"], { stdio: "ignore", timeout: Number(process.env.DISCIPLINE_UPDATE_TIMEOUT_MS) || 40000, env: { ...process.env, DISCIPLINE_FRESHNESS_UPDATING: "1" } });
  return !r.error && r.status === 0 && existsSync(join(CACHE(latest), "CHANGED.txt"));
}

/* CHANGED.txt entries newer than `loaded`, newest first, each cut to its first 3 lines (<= 600 chars), the whole under 3500. */
function delta(loaded, latest) {
  let text; try { text = readFileSync(join(CACHE(latest), "CHANGED.txt"), "utf8"); } catch { return ""; }
  const entries = text.split(/\n(?=\d+\.\d+\.\d+ — )/).map((e) => ({ v: e.match(/^(\d+\.\d+\.\d+) — /)?.[1], e })).filter((x) => x.v && older(loaded, x.v) && !older(latest, x.v)).sort((a, b) => (older(a.v, b.v) ? 1 : older(b.v, a.v) ? -1 : 0));
  let out = "", used = 0;
  for (const { e } of entries) {
    let t = e.trim().split("\n").slice(0, 3).join("\n");
    if (t.length > 600) t = `${t.slice(0, 597)}...`;
    if (out.length + t.length > 3500) break;
    out += `${t}\n\n`; used++;
  }
  return out ? `\nWhat changed since ${loaded} (${used} of ${entries.length} release notes, newest first; each cut to its first lines, full text: ${CACHE(latest)}/CHANGED.txt):\n${out.trim()}` : "";
}

const WAKE_EVERY_MS = 6e5;
const CHECKED = () => join(homedir(), ".claude", "plugin-freshness-check.json");
async function start(event = "SessionStart") {
  const loaded = loadedVersion(), latest = await latestVersion();
  if (!loaded || !latest) return;
  if (!older(loaded, latest)) { try { rmSync(MARKER(), { force: true }); mkdirSync(dirname(CHECKED()), { recursive: true }); writeFileSync(CHECKED(), JSON.stringify({ at: Number(process.env.DISCIPLINE_NOW_MS) || Date.now() })); } catch {} return; }
  const prior = readJson(MARKER());
  const onDisk = ensureOnDisk(latest);
  const first = onDisk && prior.injected !== latest;
  mkdirSync(dirname(MARKER()), { recursive: true });
  writeFileSync(MARKER(), JSON.stringify({ loaded, latest, injected: onDisk ? latest : prior.injected, checkedAt: Date.now() }));
  const ctx = message(loaded, latest, onDisk ? CACHE(latest) : null) + (first ? delta(loaded, latest) : "");
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: ctx } }));
}

/* Every wake: a stale session repeats the short line (compaction safe) and gets each new release's delta once; the network is
   asked at most every 10 minutes, and while the last answer said "behind" the cached latest is reused in between. */
async function wake() {
  const m = readJson(MARKER()), now = Number(process.env.DISCIPLINE_NOW_MS) || Date.now();
  if (!m.checkedAt && now - (readJson(CHECKED()).at || 0) < WAKE_EVERY_MS) return;
  if (m.checkedAt && now - m.checkedAt < WAKE_EVERY_MS) {
    const loaded = loadedVersion();
    if (!loaded || !m.latest || !older(loaded, m.latest)) return;
    const onDisk = existsSync(join(CACHE(m.latest), "CHANGED.txt"));
    return process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: message(loaded, m.latest, onDisk ? CACHE(m.latest) : null) } }));
  }
  await start("UserPromptSubmit");
}

if (process.argv[1]?.endsWith("plugin-freshness.mjs")) {
  try { try { SID = String(JSON.parse(readFileSync(0, "utf8")).session_id || ""); } catch {} if (process.argv[2] === "start") await start(); else if (process.argv[2] === "wake") await wake(); } catch { /* silent */ }
}
