#!/usr/bin/env node
/* PreToolUse + PostToolUse (Bash) — DISC-519. Records which files a design-system registry wrote, so the system-source checks
   trust what the registry wrote and nothing a thread claims (Jarrad, 14 Dec 2026: "Release 516/517, rebuild 519", installed
   files "proven against Pro's own source"; a self-written `system: installed` comment leaked across four review rounds).
   - Before a `shadcn add` runs: lists the tree's code files (time and size), kept by tool call id.
   - After it succeeds (Claude Code sends PostToolUse only for a call that did not fail): every code file it created or
     changed goes into the install ledger of its design-system folder, with the hash of what was written.
   - After a `shadcn view <item>` succeeds: each repo file whose code matches a file of the item in that output (the item's
     real source, served by its registry) goes into the ledger, for a block installed before this rule (Tally's App Shell 1).
   Ledger, the hook's copy and trust: hooks/scripts/lib/system-installs.mjs. Never blocks; any error passes silently. */
import { readFileSync, realpathSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { shadcnCalls, systemOf } from "../scripts/lib/system-source-lib.mjs";
import { normalise, readState, record, snapshot, updateState, viewItems, written } from "../scripts/lib/system-installs.mjs";
import { spawnSync } from "node:child_process";

const DAY = 864e5;
const SOURCE = /\.(tsx|ts|jsx|js|mjs|vue|svelte|astro)$/; // what a component is; styles and config the add touches are not
/* The folder to list for an add: the git top of where it runs (a monorepo's add writes into its ui package too). */
const topOf = (cwd) => { const t = spawnSync("git", ["-C", cwd, "rev-parse", "--show-toplevel"], { encoding: "utf8" }); return t.status === 0 ? t.stdout.trim() : cwd; };
const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } };

/* One hook run: input as Claude Code sends it; returns what it recorded (for tests). */
export function handle(input, now = Date.now()) {
  if (input.tool_name !== "Bash") return null;
  const calls = shadcnCalls(input.tool_input?.command, input.cwd || process.cwd());
  if (!calls.length) return null;
  const id = String(input.tool_use_id || "");
  const meta = { at: new Date(now).toISOString(), session: String(input.session_id || ""), toolUseId: id };
  const adds = calls.filter((c) => c.verb === "add");
  if (input.hook_event_name === "PreToolUse") {
    if (!adds.length || !id) return null;
    const lists = Object.fromEntries([...new Set(adds.map((c) => topOf(c.cwd)))].map((top) => [top, snapshot(top)]));
    const items = adds.flatMap((c) => c.items);
    updateState((s) => ({ ...s, pending: { ...Object.fromEntries(Object.entries(s.pending || {}).filter(([, v]) => now - (v.t || 0) < DAY)), [id]: { t: now, lists, items } } }));
    return { pending: Object.keys(lists) };
  }
  if (input.hook_event_name !== "PostToolUse") return null;
  const found = [];
  const pend = readState().pending?.[id];
  if (adds.length && pend) {
    for (const [top, before] of Object.entries(pend.lists || {}))
      for (const rel of written(before, snapshot(top))) {
        const abs = join(top, rel), sys = systemOf(abs), text = read(abs);
        if (sys && text != null && SOURCE.test(rel) && !relative(sys.root, abs).startsWith("..")) found.push({ root: sys.root, rel: relative(sys.root, abs).split("\\").join("/"), text, items: pend.items, via: "add" });
      }
    updateState((s) => { const p = { ...(s.pending || {}) }; delete p[id]; return { ...s, pending: p }; });
  }
  for (const c of calls.filter((x) => x.verb === "view")) {
    const sys = systemOf(join(c.cwd, "_"));
    if (!sys) continue;
    const out = String(input.tool_response?.stdout ?? input.tool_response ?? "");
    for (const item of viewItems(out)) {
      const name = c.items.find((x) => x.split("/").pop() === item.name) || item.name;
      for (const f of item.files) {
        if (typeof f?.content !== "string" || !f.content.trim()) continue;
        const want = normalise(f.content), base = basename(String(f.target || f.path || ""));
        for (const rel of Object.keys(snapshot(sys.root)).filter((r) => basename(r) === base)) {
          const text = read(join(sys.root, rel));
          if (text != null && normalise(text) === want) found.push({ root: sys.root, rel, text, items: [name], via: "view" });
        }
      }
    }
  }
  if (!found.length) return { recorded: [] };
  record(found, meta);
  return { recorded: found.map((f) => `${f.root}:${f.rel}`) };
}

function run() {
  try { handle(JSON.parse(readFileSync(0, "utf8") || "{}"), Number(process.env.DISCIPLINE_NOW_MS) || Date.now()); } catch {}
  process.exit(0);
}

try { if (realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) run(); } catch {}
