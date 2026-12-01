// DISC-288: wrap and pause-resume point at the pinned-checklist reconcile (Running now) and the Done-this-session clear.
// Run: node --test hooks/scripts/disc288-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flat = (p) => readFileSync(join(repo, p), "utf8").replace(/\s+/g, " ");
