// 1.229.0: lane-end.mjs and lane-sweep.mjs are shims for thread-end.mjs and thread-sweep.mjs; vault notes and queued Mac jobs still call the old names.
// Run: node --test hooks/scripts/lane-shims.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const run = (f, args = []) => spawnSync(process.execPath, [join(HERE, f), ...args], { encoding: "utf8" });

test("lane-end.mjs runs thread-end's main, with the same output and exit", () => {
  const a = run("lane-end.mjs"), b = run("thread-end.mjs");
  assert.equal(a.status, 1); assert.equal(a.status, b.status);
  assert.match(a.stderr, /thread-end: missing required args/); assert.equal(a.stderr, b.stderr);
});

test("lane-sweep.mjs runs thread-sweep's main", () => {
  const dir = mkdtempSync(join(tmpdir(), "shim-sweep-"));
  const a = run("lane-sweep.mjs", ["--dry-run", "--session-dir", dir]);
  assert.equal(a.status, 0); assert.match(a.stdout + a.stderr, /thread-sweep: nothing to stop/);
});

test("importing thread-end.mjs as a module does not run its main", () => {
  const r = spawnSync(process.execPath, ["-e", `import(${JSON.stringify(join(HERE, "thread-end.mjs"))}).then(() => process.exit(0))`], { encoding: "utf8" });
  assert.equal(r.status, 0); assert.equal(r.stderr, "");
});
