// DISC-344 (operator s95: "yes" — he starts the next coordinator himself; supersedes DISC-320). Pins the prose that carries it:
// wrap never calls create_session for the next coordinator (each child deepened the lineage; s95 hit depth 8 of 8 and every helper
// and send_later was refused) and ends with a one-line "start a new session" handoff. No hook or skill asks for /reload-plugins
// (the Claude app has none; DISC-341/342).
// Run: node --test hooks/scripts/disc344-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flat = (p) => readFileSync(join(root, p), "utf8").replace(/\s+/g, " ");
