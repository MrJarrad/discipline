// DISC-302 (operator s81: "can you make sure status in the needed from you doc get updated with responses") and
// DISC-305 (operator s81: "I think status is correct"; "a way to group different projects within the doc may be worthwhile").
// Mechanisms: queue-page-sync.mjs (chipChanges; heading placement moved to status-layout.mjs, DISC-312) (needed-from-you-stop.mjs retired 1 Dec 2026); this pins the prose.
// Run: node --test hooks/scripts/disc302-305-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flat = (p) => readFileSync(join(root, p), "utf8").replace(/\s+/g, " ");
