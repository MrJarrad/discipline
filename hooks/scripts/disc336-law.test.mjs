// DISC-336: row-add.mjs refuses an unlabelled open backlog row (the next-row stop hook it fed was retired
// 1 Dec 2026 with sessions). Edge cases live in row-add.test.mjs.
// Run: node --test hooks/scripts/disc336-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { rowAdd } from "./row-add.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
test("row-add refuses an open backlog row with no owner label; --owner writes it", () => {
  process.env.DISCIPLINE_MARKER_DIR ??= mkdtempSync(join(tmpdir(), "disc336-mk-"));
  const v = mkdtempSync(join(tmpdir(), "disc336-v-"));
  mkdirSync(join(v, "projects/zz"), { recursive: true });
  writeFileSync(join(v, "projects/zz/zz-queue.md"), "---\nkind: queue\nprefix: ZZ\n---\n| # | Needed | Where | Why | Recommended |\n| - | - | - | - | - |\n");
  writeFileSync(join(v, "projects/zz/zz-backlog.md"), "---\nkind: backlog\nprefix: ZZ\n---\n## Open\n\n| # | Item | Raised | Status |\n| - | --- | --- | --- |\n\n## Done\n\n| # | Item | Raised | Status |\n| - | --- | --- | --- |\n");
  const refused = rowAdd({ vault: v, prefix: "ZZ", to: "backlog", text: "an unlabelled thing", offline: true });
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /--owner/);
  const ok = rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Mac", text: "check it in WebKit", offline: true });
  assert.match(readFileSync(join(v, "projects/zz/zz-backlog.md"), "utf8"), new RegExp(`\\| ${ok.id} \\| check it in WebKit\\. Mac\\. \\|`));
});
