// 1.129.0 (backlog 162): relayed facts, empty retriggers, struck queue rows.
// Run: node --test hooks/scripts/queue-row-strike.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { replaceRowById } from "./thread-end.mjs";
import { isStruckRow } from "./queue-write-check.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const queue = ["| PF-545 | ~~old row~~ — done |  |  |", "| PF-546 | open row |  |  |", ""].join("\n");

test("isStruckRow reads the first cell after the number", () => {
  assert.equal(isStruckRow("| 545 | ~~old~~ |"), true);
  assert.equal(isStruckRow("| PF-545 | ~~old~~ |"), true);
  assert.equal(isStruckRow("| PF-546 | open ~~x~~ |"), false);
  assert.equal(isStruckRow("| 546 | open ~~x~~ |"), false);
});

test("replaceRow refuses to overwrite a struck row, writes nothing", () => {
  const r = replaceRowById(queue, "PF-545", "| PF-545 | ~~new~~ |");
  assert.equal(r.ok, false);
  assert.match(r.reason, /already struck/);
});

test("replaceRow still strikes an open row", () => {
  const r = replaceRowById(queue, "PF-546", "| PF-546 | ~~open row~~ — done |");
  assert.equal(r.ok, true);
});
