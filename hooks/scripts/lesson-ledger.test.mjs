// Tests for lesson-ledger.mjs — the ledger that makes "lessons ship or say
// why not" mechanical. Fixture vaults are built in a tmpdir; the live vault is
// never read by this suite.
// Run: node --test scripts/lesson-ledger.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  lintLessonLedger,
  formatLedgerReport,
  namedRulingsFromChangedEntry,
  topChangedEntry,
} from "./lesson-ledger.mjs";

const SCRIPT = join(import.meta.dirname, "lesson-ledger.mjs");

// Builds a fixture vault: { "fleet/lessons/a.md": "<encoded value>|null" }.
// A null value writes frontmatter with no `encoded:` key at all.
function fixtureVault(records) {
  const root = mkdtempSync(join(tmpdir(), "lesson-ledger-test-"));
  for (const [rel, encoded] of Object.entries(records)) {
    const full = join(root, rel);
    mkdirSync(join(full, ".."), { recursive: true });
    // A string is the encoded: value; an object { encoded, retires } adds the retires: field.
    const rec = encoded !== null && typeof encoded === "object" ? encoded : { encoded };
    const fm = [
      "---",
      "name: fixture",
      ...(rec.encoded == null ? [] : [`encoded: ${rec.encoded}`]),
      ...(rec.retires == null ? [] : [`retires: ${rec.retires}`]),
      ...(rec.budget == null ? [] : [`budget: ${rec.budget}`]),
      ...(rec.scope == null ? [] : [`scope: ${rec.scope}`]),
      ...(rec.target == null ? [] : [`target: ${rec.target}`]),
      "---",
      "",
      "body",
    ];
    writeFileSync(full, fm.join("\n"));
  }
  return root;
}

function withVault(records, fn) {
  const root = fixtureVault(records);
  try {
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("a vault where every lesson and ruling carries encoded: is clean", () => {
  withVault(
    {
      "fleet/lessons/a.md": "1.73.0",
      "fleet/lessons/b.md": "pre-1.73.0",
      "fleet/rulings/c.md": "skipped(hoverboard-rig-specific)",
    },
    (root) => {
      const result = lintLessonLedger(root);
      assert.equal(result.files.length, 3);
      assert.deepEqual(result.missing, []);
      assert.deepEqual(result.invalid, []);
      assert.equal(result.ok, true);
    },
  );
});

test("a lesson with no encoded: field is reported missing and fails", () => {
  withVault({ "fleet/lessons/a.md": "1.73.0", "fleet/lessons/unshipped.md": null }, (root) => {
    const result = lintLessonLedger(root);
    assert.equal(result.ok, false);
    assert.equal(result.missing.length, 1);
    assert.match(result.missing[0].file, /unshipped\.md$/);
  });
});

test("an off-grammar encoded: value is invalid, not silently accepted", () => {
  withVault({ "fleet/rulings/a.md": "yes", "fleet/rulings/b.md": "skipped()" }, (root) => {
    const result = lintLessonLedger(root);
    assert.equal(result.ok, false);
    assert.equal(result.invalid.length, 2, JSON.stringify(result.invalid));
    assert.deepEqual(
      result.invalid.map((i) => i.value).sort(),
      ["skipped()", "yes"],
      "skipped() with no reason is not a disposition",
    );
  });
});

test("queued is clean without --release and a failure with it", () => {
  withVault({ "fleet/lessons/a.md": "queued" }, (root) => {
    assert.equal(lintLessonLedger(root).ok, true, "a queued lesson is legal between releases");
    const gated = lintLessonLedger(root, { release: "1.73.0" });
    assert.equal(gated.ok, false);
    assert.equal(gated.queued.length, 1);
    assert.match(formatLedgerReport(gated, root), /still queued/);
  });
});

test("the house-convention index files are exempt and subfolders are out of scope", () => {
  withVault(
    {
      "fleet/lessons/fleet-lessons.md": null,
      "fleet/lessons/lessons.md": null,
      "fleet/rulings/fleet-rulings.md": null,
      "fleet/lessons/archive/old.md": null,
      "fleet/lessons/a.md": "1.73.0",
    },
    (root) => {
      const result = lintLessonLedger(root);
      assert.equal(result.files.length, 1, result.files.join("\n"));
      assert.equal(result.ok, true);
    },
  );
});

test("kind: index in the frontmatter exempts a file whatever its stem", () => {
  const root = fixtureVault({ "fleet/rulings/a.md": "1.73.0" });
  try {
    writeFileSync(
      join(root, "fleet", "rulings", "token-rulings.md"),
      "---\nname: token-rulings\nkind: index\n---\n\nbody\n",
    );
    const result = lintLessonLedger(root);
    assert.equal(result.files.length, 1, result.files.join("\n"));
    assert.equal(result.ok, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a vault with no fleet directories at all is clean, not an error", () => {
  withVault({ "projects/x/note.md": "1.73.0" }, (root) => {
    const result = lintLessonLedger(root);
    assert.deepEqual(result.files, []);
    assert.equal(result.ok, true);
  });
});

test("an encoded: line in the body below the frontmatter is not the field", () => {
  const root = mkdtempSync(join(tmpdir(), "lesson-ledger-body-"));
  try {
    mkdirSync(join(root, "fleet/lessons"), { recursive: true });
    writeFileSync(join(root, "fleet/lessons/a.md"), "---\nname: x\n---\n\nencoded: 1.73.0\n");
    const result = lintLessonLedger(root);
    assert.equal(result.ok, false);
    assert.equal(result.missing.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ---- named-only release scoping (2026-09-21, lane-progress-file) ---------

test("a queued ruling not named by the release entry warns instead of blocking", () => {
  withVault(
    { "fleet/rulings/unrelated-topic.md": "queued", "fleet/rulings/named-one.md": "queued" },
    (root) => {
      const gated = lintLessonLedger(root, {
        release: "1.88.0",
        namedRulings: new Set(["named-one"]),
      });
      assert.equal(gated.ok, false, "the named ruling still blocks");
      assert.equal(gated.queued.length, 1);
      assert.match(gated.queued[0].file, /named-one\.md$/);
      assert.equal(gated.queuedWarning.length, 1);
      assert.match(gated.queuedWarning[0].file, /unrelated-topic\.md$/);
      assert.match(formatLedgerReport(gated, root), /warning only.*unrelated-topic\.md/s);
    },
  );
});

test("a release entry that names none of the queued rulings passes clean", () => {
  withVault({ "fleet/rulings/unrelated-topic.md": "queued" }, (root) => {
    const gated = lintLessonLedger(root, { release: "1.88.0", namedRulings: new Set(["other-thing"]) });
    assert.equal(gated.ok, true);
    assert.equal(gated.queued.length, 0);
    assert.equal(gated.queuedWarning.length, 1);
  });
});

test("a queued lesson always blocks, named-scoping is rulings-only", () => {
  withVault({ "fleet/lessons/unrelated-topic.md": "queued" }, (root) => {
    const gated = lintLessonLedger(root, { release: "1.88.0", namedRulings: new Set(["named-one"]) });
    assert.equal(gated.ok, false);
    assert.equal(gated.queued.length, 1);
    assert.equal(gated.queuedWarning.length, 0);
  });
});

test("omitting namedRulings keeps the prior unscoped behaviour — every queued ruling blocks", () => {
  withVault({ "fleet/rulings/unrelated-topic.md": "queued" }, (root) => {
    const gated = lintLessonLedger(root, { release: "1.88.0" });
    assert.equal(gated.ok, false);
    assert.equal(gated.queued.length, 1);
  });
});

test("namedRulingsFromChangedEntry reads [[stem]] wiki-links and fleet/rulings paths", () => {
  const entry = "1.88.0 — ships [[2026-09-21-lane-progress-file]] and also fleet/rulings/2026-09-19-gates-assert-mechanism-not-values.md, unrelated text.";
  const names = namedRulingsFromChangedEntry(entry);
  assert.ok(names.has("2026-09-21-lane-progress-file"));
  assert.ok(names.has("2026-09-19-gates-assert-mechanism-not-values"));
  assert.equal(names.size, 2);
});

test("namedRulingsFromChangedEntry reads a backticked `<stem>.md` name", () => {
  const entry = "1.111.0 — closes `jhd-discipline-handover.md` and `projects/x/decisions/2026-10-02-gate-finding.md`.";
  const names = namedRulingsFromChangedEntry(entry);
  assert.ok(names.has("jhd-discipline-handover"));
  assert.ok(names.has("2026-10-02-gate-finding"));
});

test("topChangedEntry stops at the first blank line", () => {
  const text = "1.88.0 — first entry text\nmore of the first entry\n\n1.87.0 — second entry\n";
  assert.equal(topChangedEntry(text), "1.88.0 — first entry text\nmore of the first entry");
});

// ---- CLI contract ---------------------------------------------------------

function runCli(args) {
  try {
    const stdout = execFileSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
    return { code: 0, stdout };
  } catch (err) {
    return { code: err.status, stdout: err.stdout || "", stderr: err.stderr || "" };
  }
}

test("CLI exits 0 on a clean vault and prints the record count", () => {
  withVault({ "fleet/lessons/a.md": "1.73.0" }, (root) => {
    const { code, stdout } = runCli([root]);
    assert.equal(code, 0, stdout);
    assert.match(stdout, /1 record\(s\) clean/);
  });
});

test("CLI exits 0 on this vault's own index files left unstamped", () => {
  withVault(
    {
      "fleet/lessons/fleet-lessons.md": null,
      "fleet/rulings/fleet-rulings.md": null,
      "fleet/lessons/a.md": "1.73.0",
    },
    (root) => {
      const { code, stdout } = runCli([root, "--release", "1.73.0"]);
      assert.equal(code, 0, stdout);
      assert.match(stdout, /1 record\(s\) clean/);
    },
  );
});

test("CLI exits 1 on a missing field", () => {
  withVault({ "fleet/lessons/a.md": null }, (root) => {
    const { code, stdout } = runCli([root]);
    assert.equal(code, 1, stdout);
    assert.match(stdout, /missing encoded:/);
  });
});

test("CLI --release exits 1 while any lesson is still queued", () => {
  withVault({ "fleet/lessons/a.md": "queued" }, (root) => {
    assert.equal(runCli([root]).code, 0);
    const gated = runCli([root, "--release", "1.73.0"]);
    assert.equal(gated.code, 1, gated.stdout);
    assert.match(gated.stdout, /1\.73\.0/);
  });
});

test("CLI accepts the vault root after the --release flag", () => {
  withVault({ "fleet/lessons/a.md": "1.73.0" }, (root) => {
    const { code, stdout } = runCli(["--release", "1.73.0", root]);
    assert.equal(code, 0, stdout);
    assert.match(stdout, /for release 1\.73\.0/);
  });
});

test("CLI exits 2 with no vault root and 2 on a nonexistent one", () => {
  assert.equal(runCli([]).code, 2);
  assert.equal(runCli([join(tmpdir(), "no-such-vault-root-xyz")]).code, 2);
});

// ---- merged(<file>) verdict and retires: field (DISC-359) -----------------

test("merged(<file>) passes when the named file exists in the vault", () => {
  withVault({ "fleet/lessons/a.md": "merged(notes/target.md)", "notes/target.md": "1.0.0" }, (root) => {
    const result = lintLessonLedger(root);
    assert.deepEqual(result.invalid, []);
    assert.equal(result.ok, true);
  });
});

test("merged(<file>) passes for a plugin file, with :line suffixes and several files", () => {
  withVault(
    { "fleet/lessons/a.md": "merged(hooks/scripts/lesson-ledger.mjs:12; hooks/bin/commit-gate.mjs:160,183)" },
    (root) => assert.equal(lintLessonLedger(root).ok, true),
  );
});

test("merged(<file>) naming a file that does not exist is invalid", () => {
  withVault({ "fleet/lessons/a.md": "merged(notes/nowhere.md)" }, (root) => {
    const result = lintLessonLedger(root);
    assert.equal(result.invalid.length, 1);
    assert.match(result.invalid[0].reason, /nowhere\.md/);
    assert.equal(result.ok, false);
  });
});

test("merged() with no file is invalid", () => {
  withVault({ "fleet/lessons/a.md": "merged()" }, (root) => assert.equal(lintLessonLedger(root).ok, false));
});

test("existing skipped(merged: <file:line>) entries keep passing", () => {
  withVault({ "fleet/lessons/a.md": "skipped(merged: output-styles/discipline.md:47; skills/merge-review/SKILL.md:19)" }, (root) => {
    assert.equal(lintLessonLedger(root).ok, true);
  });
});

test("retires: naming existing lessons and rulings passes", () => {
  withVault(
    {
      "fleet/lessons/old.md": "1.0.0",
      "fleet/rulings/older.md": "1.0.0",
      "fleet/lessons/new.md": { encoded: "1.1.0", retires: "old, older.md" },
    },
    (root) => {
      const result = lintLessonLedger(root);
      assert.deepEqual(result.invalid, []);
      assert.equal(result.ok, true);
    },
  );
});

test("retires: accepts a bracketed list", () => {
  withVault(
    { "fleet/lessons/old.md": "1.0.0", "fleet/lessons/new.md": { encoded: "1.1.0", retires: "[old]" } },
    (root) => assert.equal(lintLessonLedger(root).ok, true),
  );
});

test("retires: naming a lesson that does not exist is invalid", () => {
  withVault({ "fleet/lessons/new.md": { encoded: "1.1.0", retires: "ghost" } }, (root) => {
    const result = lintLessonLedger(root);
    assert.equal(result.invalid.length, 1);
    assert.match(result.invalid[0].reason, /ghost/);
    assert.match(formatLedgerReport(result, root), /ghost/);
    assert.equal(result.ok, false);
  });
});

test("an empty retires: is invalid; an absent one is fine", () => {
  withVault({ "fleet/lessons/new.md": { encoded: "1.1.0", retires: "" } }, (root) => {
    assert.equal(lintLessonLedger(root).ok, false);
  });
  withVault({ "fleet/lessons/new.md": "1.1.0" }, (root) => assert.equal(lintLessonLedger(root).ok, true));
});

test("merged(<file>) escaping the vault and plugin trees with .. is invalid even when the target exists", () => {
  withVault({ "fleet/lessons/a.md": "merged(../../../../etc/passwd)" }, (root) => {
    assert.equal(lintLessonLedger(root).ok, false);
  });
  withVault({ "fleet/lessons/a.md": "merged(notes/../../../../../etc/passwd)" }, (root) => {
    assert.equal(lintLessonLedger(root).ok, false);
  });
  withVault({ "fleet/lessons/a.md": "merged(/etc/passwd)" }, (root) => {
    assert.equal(lintLessonLedger(root).ok, false);
  });
});

test("retires: escaping fleet/lessons and fleet/rulings with .. is invalid even when the target exists", () => {
  withVault(
    { "notes/secret.md": "1.0.0", "fleet/lessons/new.md": { encoded: "1.1.0", retires: "../../notes/secret" } },
    (root) => assert.equal(lintLessonLedger(root).ok, false),
  );
  withVault(
    { "fleet/lessons/new.md": { encoded: "1.1.0", retires: "../rulings/old" }, "fleet/rulings/old.md": "1.0.0" },
    (root) => assert.equal(lintLessonLedger(root).ok, false),
  );
});

test("five queued records make a release due, four do not", () => {
  const queuedFiles = (n) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`fleet/lessons/q${i}.md`, "queued"]));
  withVault(queuedFiles(4), (root) => {
    const r = lintLessonLedger(root);
    assert.equal(r.releaseDue, false);
    assert.doesNotMatch(formatLedgerReport(r, root), /release due/);
  });
  withVault(queuedFiles(5), (root) => {
    const r = lintLessonLedger(root);
    assert.equal(r.releaseDue, true);
    assert.equal(r.ok, true, "a due release is a prompt, never a failure");
    assert.match(formatLedgerReport(r, root), /release due: 5 queued/);
  });
});

test("a record dated from 2026-11-27 and encoded in a release needs a budget line", () => {
  withVault(
    {
      "fleet/lessons/2026-11-27-new.md": "1.210.0",
      "fleet/lessons/2026-11-26-old.md": "1.209.0",
      "fleet/lessons/undated.md": "1.209.0",
      "fleet/lessons/2026-11-27-queued.md": "queued",
    },
    (root) => {
      const r = lintLessonLedger(root);
      assert.equal(r.ok, false);
      assert.deepEqual(r.invalid.map((i) => i.file.split("/").pop()), ["2026-11-27-new.md"]);
      assert.match(formatLedgerReport(r, root), /budget:/);
    },
  );
});

test("budget: retires(<rule>) or none(<reason>) satisfies the rule budget; a bare or empty value does not", () => {
  const rec = (budget) => ({ "fleet/lessons/2026-11-28-x.md": { encoded: "1.210.0", budget } });
  for (const good of ["retires(HARD-RULES.md rule 14)", "none(no rule added, a script change)"]) {
    withVault(rec(good), (root) => assert.equal(lintLessonLedger(root).ok, true, good));
  }
  for (const bad of ["yes", "retires()", "none( )", "retires"]) {
    withVault(rec(bad), (root) => assert.equal(lintLessonLedger(root).ok, false, bad));
  }
});

// Scope gate (2026-11-28): a ruling that changes agent behaviour in every project must land in the plugin.
const scoped = (over) => ({ "fleet/rulings/2026-11-28-x.md": { encoded: "1.211.0", budget: "none(test)", scope: "behaviour-all-projects", target: "skills/routing/SKILL.md", ...over } });

test("a behaviour-all-projects ruling encoded in a release with an existing plugin target passes", () => {
  withVault(scoped({}), (root) => assert.equal(lintLessonLedger(root).ok, true));
  withVault(scoped({ encoded: "pre-1.73.0", target: "doer-rules.md:88; skills/routing/SKILL.md" }), (root) => assert.equal(lintLessonLedger(root).ok, true));
});

test("a behaviour-all-projects ruling that is queued or skipped fails without --release", () => {
  for (const encoded of ["queued", "skipped(applied by agents reading it)"]) {
    withVault(scoped({ encoded }), (root) => {
      const r = lintLessonLedger(root);
      assert.equal(r.ok, false, encoded);
      assert.match(formatLedgerReport(r, root), /behaviour-all-projects/);
    });
  }
});

test("a behaviour-all-projects ruling needs a target naming an existing plugin file", () => {
  for (const target of [null, "", "skills/nope/SKILL.md", "../etc/passwd", "fleet/rulings/2026-11-28-x.md"]) {
    withVault(scoped({ target }), (root) => assert.equal(lintLessonLedger(root).ok, false, String(target)));
  }
});

test("merged(<vault file>) alone does not satisfy the plugin target", () => {
  withVault(
    { ...scoped({ encoded: "merged(fleet/rulings/2026-11-28-x.md)", target: null }) },
    (root) => assert.equal(lintLessonLedger(root).ok, false),
  );
});

test("the other scopes are free to be queued or skipped, an unknown or missing scope is invalid", () => {
  for (const scope of ["behaviour-one-project", "state"]) {
    withVault(scoped({ scope, encoded: "queued", target: null }), (root) => assert.equal(lintLessonLedger(root).ok, true, scope));
    withVault(scoped({ scope, encoded: "skipped(project only)", target: null }), (root) => assert.equal(lintLessonLedger(root).ok, true, scope));
  }
  for (const scope of ["everywhere", null]) {
    withVault(scoped({ scope }), (root) => assert.equal(lintLessonLedger(root).ok, false, String(scope)));
  }
});

test("records dated before 2026-11-28, and lessons, are exempt from the scope gate", () => {
  withVault(
    {
      "fleet/rulings/2026-11-27-old.md": { encoded: "queued" },
      "fleet/rulings/undated.md": { encoded: "skipped(x)" },
      "fleet/lessons/2026-11-28-lesson.md": { encoded: "queued" },
    },
    (root) => assert.equal(lintLessonLedger(root).ok, true),
  );
});

test("behaviour-all-projects rulings are not held for the batch of five", () => {
  const files = Object.fromEntries(
    Array.from({ length: 5 }, (_, i) => [`fleet/rulings/2026-11-28-s${i}.md`, { encoded: "queued", scope: "state" }]),
  );
  withVault(files, (root) => assert.equal(lintLessonLedger(root).releaseDue, true));
  withVault({ ...files, "fleet/rulings/2026-11-28-b.md": { encoded: "queued", scope: "behaviour-all-projects", target: "doer-rules.md" } }, (root) => {
    const r = lintLessonLedger(root);
    assert.equal(r.behaviourDue.length, 1, "a queued behaviour ruling is named as due now");
    assert.match(formatLedgerReport(r, root), /ship now, not batched: .*2026-11-28-b\.md/);
  });
});

test("target: project-instructions is accepted, alone or beside a plugin file; a bogus token is not", () => {
  for (const target of ["project-instructions", "skills/routing/SKILL.md; project-instructions"]) {
    withVault(scoped({ target }), (root) => assert.equal(lintLessonLedger(root).ok, true, target));
  }
  withVault(scoped({ target: "project-instruction" }), (root) => assert.equal(lintLessonLedger(root).ok, false));
});

test("a relative vault root runs the same scope gate as an absolute one", () => {
  withVault({ "fleet/rulings/2026-12-02-x.md": { encoded: "skipped(vault-only: x)", scope: "behaviour-all-projects" } }, (root) => {
    const abs = lintLessonLedger(root);
    const cwd = process.cwd();
    process.chdir(root);
    try {
      const rel = lintLessonLedger(".");
      assert.equal(abs.ok, false, "behaviour-all-projects cannot be skipped");
      assert.equal(rel.ok, false, "a relative root must not skip the scope gate");
      assert.equal(rel.invalid.length, abs.invalid.length);
    } finally {
      process.chdir(cwd);
    }
  });
});
