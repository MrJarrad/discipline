#!/usr/bin/env node
/* queue-page-sync — the row-level step for a project's Status Board (DISC-288, DISC-426). The queue and backlog files stay the source of truth;
   from an ArtifactData read of the board's `cards` it prints what to add, move to done or review, the answered cards to bank, and the writes
   (lib/status-board.mjs). The whole-board plan, goals included, is status-layout.mjs. Status Docs retired 1 Dec 2026 (1.229.0): board-only.
   Usage: node queue-page-sync.mjs --vault <root> --projects PF,HB --board-json <file|-> */
import { readFileSync } from "node:fs";
import { resolveVaultRoot } from "./lib/vault-root.mjs";
import { boardPlan, parseBoardRead } from "./lib/status-board.mjs";

function main() {
  const a = process.argv.slice(2);
  const get = (k) => { const i = a.indexOf(k); return i !== -1 ? a[i + 1] : undefined; };
  const vault = get("--vault"), b = get("--board-json");
  if (!vault || !b) { console.error("usage: queue-page-sync --vault <root> --projects PF,HB --board-json <file|->"); process.exit(1); }
  try {
    const { cards } = parseBoardRead(readFileSync(b === "-" ? 0 : b, "utf8"));
    const p = boardPlan({ vault: resolveVaultRoot(vault), prefixes: String(get("--projects") || "").split(",").filter(Boolean), cards });
    console.log(JSON.stringify({ writes: p.writes, batches: p.batches, toAdd: p.added, toTick: p.toDone, toReview: p.toReview, answered: p.answered, lookPending: p.lookPending, unknown: p.unknown, stale: p.stale }, null, 2));
  } catch (e) { console.error(`queue-page-sync: ${e.message}`); process.exit(1); }
}

if (process.argv[1] && process.argv[1].endsWith("queue-page-sync.mjs")) main();
