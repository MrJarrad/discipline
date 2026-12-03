#!/usr/bin/env node
/* SubagentStop — the primary half of "lanes are removed from the registry
   on completion or thread-sweep" (`progress-hooks` fix round, 2026-09-27).
   Fires in the PARENT session the moment a dispatched doer's own session
   ends — the exact moment its lane stops needing to be watched. Resolves
   the just-finished session's own progress path from the first user message
   of its own transcript (the brief) and removes that one entry from the
   registry.

   Reviewer round 2 red finding, fixed: a `SubagentStop` hook's input carries
   TWO distinct transcript fields — `transcript_path` (the PARENT session's
   own transcript, the one that just received the completion event) and
   `agent_transcript_path` (the subagent's own transcript — the one that
   actually carries the finished lane's brief, `## Progress` path and all).
   Reading `transcript_path` here would read the wrong file — the parent's
   transcript never contains the doer's own first-user-message brief in the
   shape `firstUserMessageText`/`resolveProgressPath` expect. Must be
   `agent_transcript_path`.

   A lane the dispatch gate never registered (a `line` lane, or a dispatch
   this hook cannot resolve a path for) removes nothing — a no-op, not an
   error. `thread-sweep.mjs` is the backstop for a lane whose SubagentStop
   never fired at all (a crashed or force-stopped session) — see its own
   `--purge-stale-registry` mode. */
import { readFileSync, existsSync } from "node:fs";
import { removeLane, withRegistryLock, expandHome } from "./progress-registry.mjs";
import { findProgressPath, progressSectionText } from "./agent-dispatch-gate.mjs";

/* The text of the FIRST user message that carries content: the brief. Returns
   "" on anything unreadable (bad JSON, no user message) rather than throwing. */
export function firstUserMessageText(transcriptText) {
  for (const line of String(transcriptText).split("\n")) {
    if (!line.trim()) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    if (rec?.type !== "user") continue;
    const content = rec?.message?.content;
    if (typeof content === "string" && content.trim()) return content;
    if (Array.isArray(content)) {
      const text = content
        .filter((b) => b?.type === "text" && typeof b.text === "string")
        .map((b) => b.text)
        .join("\n");
      if (text.trim()) return text;
    }
  }
  return "";
}

/* The progress-file path a brief's `## Progress` section names, or null
   (a `Size: line` lane, or no such section). Uses the dispatch gate's own path
   grammar, so a brief the gate accepted is read the same way here. */
export function resolveProgressPath(briefText) {
  const section = progressSectionText(briefText);
  return section ? findProgressPath(section) : null;
}

function readHookInput() {
  try {
    return JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    return {};
  }
}

function main() {
  const input = readHookInput();
  const transcriptPath = input.agent_transcript_path;
  if (!transcriptPath || !existsSync(transcriptPath)) process.exit(0);

  let brief = "";
  try {
    brief = firstUserMessageText(readFileSync(transcriptPath, "utf8"));
  } catch {
    process.exit(0);
  }

  const rawPath = resolveProgressPath(brief);
  if (!rawPath) process.exit(0);

  try {
    withRegistryLock((entries) => removeLane(entries, expandHome(rawPath)));
  } catch {
    /* cleanup failure is never worse than a stale-but-harmless registry row */
  }
  process.exit(0);
}

if (process.argv[1] && process.argv[1].endsWith("progress-registry-cleanup.mjs")) main();
