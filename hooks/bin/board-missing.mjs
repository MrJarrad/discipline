#!/usr/bin/env node
/* UserPromptSubmit — a project with no Status Board gets one (operator 6 Dec 2026: "canvas project for example doesn't seem to have
   one", "I don't think capture has one either"; his question before it: should every project create a board on setup). Canvas and Capture
   were split out of JHD, not made by `new-product`, so step 4 never ran for them and the registry's "create from inside the project"
   had no owner. The owner is now the coordinator, by this hook: on each wake it reads the vault registry (the clone, or the shared-files
   mirror a coordinator has) and, when this project's row has no board link or the project has no row, tells the coordinator to start
   the creation thread. Silent in a thread (its first wake names the thread session) and whenever the project has a board. Any error -> silent exit 0. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveVault } from "../scripts/lib/resolve-vault.mjs";

const MIRROR = "/mnt/project-files/vault";
const LINK = /https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]+/;
const norm = (s) => String(s).toLowerCase().replace(/\(.*$/, "").replace(/[^a-z0-9]+/g, " ").trim();

/* "have" | "missing" | null (no registry readable, or project unnamed). Pure on its inputs. */
export function boardState(registryText, project) {
  const want = norm(project);
  if (!want || !registryText) return null;
  let row = null;
  for (const line of registryText.split(/\r?\n/)) {
    const c = line.split("|").slice(1, -1).map((x) => x.trim());
    if (c.length >= 2 && c[0] !== "Project" && !/^-+$/.test(c[0]) && norm(c[0]) === want) row = c;
  }
  return row && LINK.test(row[1]) ? "have" : "missing";
}

export function notice(prompt, { registry, exists = existsSync, read = (p) => readFileSync(p, "utf8") } = {}) {
  const project = /<project\b[^>]*\bname="([^"]+)"/.exec(prompt)?.[1];
  if (!project || /session for this thread/.test(prompt)) return "";
  let text = "";
  for (const p of registry ? [registry] : [join(resolveVault({ need: "fleet" })?.root || "/nonexistent", "fleet", "status-board-registry.md"), join(MIRROR, "fleet", "status-board-registry.md")]) {
    try { if (exists(p)) { text = read(p); break; } } catch { /* next */ }
  }
  if (boardState(text, project) !== "missing") return "";
  return `NO STATUS BOARD for ${project}: the vault registry (fleet/status-board-registry.md) has no board for this project. If you are its coordinator, start one thread in this project now, without asking Jarrad: title "Create Status Board", brief = the status-board skill § Create a board (a thread in the project, so its comment task lands here), seeded from the project brief's goals ("needs a goal" where none is written) and the backlog rows, ending with the board URL and task id in the registry and the brief. Starting it is routine plumbing: one line to him, no ask. This notice repeats on every wake until the registry shows the board.`;
}

if (process.argv[1]?.endsWith("board-missing.mjs")) {
  try {
    const ctx = notice(JSON.parse(readFileSync(0, "utf8")).prompt || "");
    if (ctx) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: ctx } }));
  } catch { /* silent */ }
}
