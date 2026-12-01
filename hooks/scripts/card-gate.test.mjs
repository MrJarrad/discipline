// DISC-367 slice 2: a behaviour change in a mapped module needs its feature card in the same PR.
// Seams: cardGate (pure), the CLI over a real git repo (--base/--head), no network.
// Run: node --test hooks/scripts/card-gate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { cardGate, parseModuleIndex } from "./card-gate.mjs";

const cli = join(dirname(fileURLToPath(import.meta.url)), "card-gate.mjs");
const INVENTORY = [
  "## Module index", "",
  "### `time-circuits` (2)", "", "| Module | Imported by (modules) |", "| --- | --- |",
  "| `components/time-circuits.tsx` | 2 |", "| `lib/time-circuits-state.ts` | 1 |", "",
  "### `hoverboard` (1)", "", "| Module | Imported by (modules) |", "| --- | --- |",
  "| `components/hoverboard.tsx` | 1 |", "",
  "### `shared` (1)", "", "| Module | Imported by (modules) |", "| --- | --- |",
  "| `lib/cn.ts` | 40 |", "",
].join("\n");
const index = parseModuleIndex(INVENTORY);
const verdict = (files, exempt) => cardGate({ files, index, exempt });

test("the module index maps each module path under src/ to its feature", () => {
  assert.equal(index.get("src/components/time-circuits.tsx"), "time-circuits");
  assert.equal(index.get("src/lib/cn.ts"), "shared");
  assert.equal(index.size, 4);
});

test("a mapped module changed with no card is a miss naming the module and the card path", () => {
  const v = verdict(["src/components/time-circuits.tsx"]);
  assert.equal(v.ok, false);
  assert.deepEqual(v.missing, [{ feature: "time-circuits", card: "docs/site/cards/time-circuits.md", modules: ["src/components/time-circuits.tsx"] }]);
});

test("the same change with its card in the diff passes", () => {
  assert.equal(verdict(["src/components/time-circuits.tsx", "docs/site/cards/time-circuits.md"]).ok, true);
});

test("a card for another feature does not cover the change", () => {
  assert.equal(verdict(["src/lib/time-circuits-state.ts", "docs/site/cards/hoverboard.md"]).ok, false);
});

test("two features changed need both cards; each miss is listed", () => {
  const v = verdict(["src/components/time-circuits.tsx", "src/components/hoverboard.tsx", "docs/site/cards/hoverboard.md"]);
  assert.deepEqual(v.missing.map((m) => m.feature), ["time-circuits"]);
});

test("a docs-only, test-only or non-module change passes", () => {
  assert.equal(verdict(["README.md", "docs/site/inventory.md", "src/components/time-circuits.test.tsx", "src/app/page.tsx"]).ok, true);
});

test("a shared module change needs no card (it carries no behaviour of its own)", () => {
  assert.equal(verdict(["src/lib/cn.ts"]).ok, true);
});

test("a new module the index does not map is its own failure, not a pass", () => {
  const v = verdict(["src/components/brand-new.tsx"]);
  assert.equal(v.ok, false);
  assert.deepEqual(v.unmapped, ["src/components/brand-new.tsx"]);
});

test("a new module passes when the same diff adds it to inventory.md and the card", () => {
  const next = parseModuleIndex(INVENTORY.replace("| `lib/cn.ts` | 40 |", "| `lib/cn.ts` | 40 |\n\n### `brand-new` (1)\n\n| Module | Imported by |\n| --- | --- |\n| `components/brand-new.tsx` | 0 |"));
  const v = cardGate({ files: ["src/components/brand-new.tsx", "docs/site/inventory.md", "docs/site/cards/brand-new.md"], index: next });
  assert.equal(v.ok, true);
});

test("`Card: no change — <reason>` passes with the reason echoed for the reviewer; an empty reason does not", () => {
  const v = verdict(["src/components/time-circuits.tsx"], "rename of a local variable");
  assert.equal(v.ok, true);
  assert.equal(v.exempt, "rename of a local variable");
  assert.equal(verdict(["src/components/time-circuits.tsx"], "  ").ok, false);
});

// CLI over a real repo: the diff comes from git, the index from the head's docs/site/inventory.md.
const sh = (cwd, ...a) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
const repo = () => {
  const d = mkdtempSync(join(tmpdir(), "cardgate-"));
  sh(d, "init", "-q", "-b", "main");
  mkdirSync(join(d, "docs/site/cards"), { recursive: true }); mkdirSync(join(d, "src/components"), { recursive: true });
  writeFileSync(join(d, "docs/site/inventory.md"), INVENTORY);
  writeFileSync(join(d, "docs/site/cards/time-circuits.md"), "card\n");
  writeFileSync(join(d, "src/components/time-circuits.tsx"), "a\n");
  sh(d, "add", "-A"); sh(d, "commit", "-qm", "base");
  return d;
};
const run = (d) => { const r = spawnSync(process.execPath, [cli, "--repo", d, "--base", "main", "--head", "HEAD"], { encoding: "utf8" }); return { code: r.status, out: JSON.parse(r.stdout) }; };

test("CLI: a code change without its card exits 1 with a JSON verdict", () => {
  const d = repo(); sh(d, "checkout", "-qb", "work");
  writeFileSync(join(d, "src/components/time-circuits.tsx"), "b\n"); sh(d, "commit", "-qam", "change");
  const r = run(d);
  assert.equal(r.code, 1);
  assert.equal(r.out.cardGate.ok, false);
});

test("CLI: card in the same branch exits 0", () => {
  const d = repo(); sh(d, "checkout", "-qb", "work");
  writeFileSync(join(d, "src/components/time-circuits.tsx"), "b\n"); writeFileSync(join(d, "docs/site/cards/time-circuits.md"), "card2\n");
  sh(d, "commit", "-qam", "change");
  assert.equal(run(d).code, 0);
});

test("CLI: a Card: no change trailer in a branch commit exempts it, reason echoed", () => {
  const d = repo(); sh(d, "checkout", "-qb", "work");
  writeFileSync(join(d, "src/components/time-circuits.tsx"), "b\n"); sh(d, "commit", "-qam", "tidy\n\nCard: no change — comment-only edit");
  const r = run(d);
  assert.equal(r.code, 0);
  assert.equal(r.out.cardGate.exempt, "comment-only edit");
});

test("CLI: a repo with no docs/site/inventory.md has the gate inactive, passing with a notice (no lock-out before the cards land)", () => {
  const d = mkdtempSync(join(tmpdir(), "cardgate-"));
  sh(d, "init", "-q", "-b", "main"); writeFileSync(join(d, "a"), "1"); sh(d, "add", "-A"); sh(d, "commit", "-qm", "b"); sh(d, "checkout", "-qb", "w");
  writeFileSync(join(d, "a"), "2"); sh(d, "commit", "-qam", "c");
  const r = run(d);
  assert.equal(r.code, 0);
  assert.equal(r.out.cardGate.ok, true);
  assert.equal(r.out.cardGate.notice, "card gate inactive: no docs/features/inventory.md or docs/site/inventory.md");
});

test("CLI: an unknown head ref still fails closed", () => {
  const d = repo();
  const r = spawnSync(process.execPath, [cli, "--repo", d, "--base", "main", "--head", "nope"], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).cardGate.ok, false);
});

test("DISC-371 CLI: a PR that deletes docs/site/inventory.md fails; it does not read as an inactive gate", () => {
  const d = repo(); sh(d, "checkout", "-qb", "work");
  sh(d, "rm", "-q", "docs/site/inventory.md"); sh(d, "commit", "-qm", "drop the map");
  const r = run(d);
  assert.equal(r.code, 1);
  assert.equal(r.out.cardGate.ok, false);
  assert.match(r.out.cardGate.reason, /inventory\.md/);
  assert.match(r.out.cardGate.reason, /restore/i);
});

test("DISC-375 CLI: `Card: no change` on a commit that deletes inventory.md exempts it, reason echoed", () => {
  const d = repo(); sh(d, "checkout", "-qb", "work");
  sh(d, "rm", "-q", "docs/site/inventory.md"); sh(d, "commit", "-qm", "drop the map\n\nCard: no change — inventory moves to the wiki");
  const r = run(d);
  assert.equal(r.code, 0);
  assert.equal(r.out.cardGate.ok, true);
  assert.match(JSON.stringify(r.out.cardGate.exempt), /inventory moves to the wiki/);
});

// DISC-431: any product repo — docs/features/, with the scope set in the inventory's front matter.
const FEATURES_INV = "---\nartifact: documentation\nmodule_root: \"\"\nmodule_dirs: packages, plugins\n---\n\n## Module index\n\n### `export` (1)\n\n| Module | n |\n| - | - |\n| `plugins/export/main.ts` | 1 |\n";
const featuresRepo = () => {
  const d = mkdtempSync(join(tmpdir(), "cardgate-f-"));
  sh(d, "init", "-q", "-b", "main");
  mkdirSync(join(d, "docs/features/cards"), { recursive: true }); mkdirSync(join(d, "plugins/export"), { recursive: true });
  writeFileSync(join(d, "docs/features/inventory.md"), FEATURES_INV);
  writeFileSync(join(d, "docs/features/cards/export.md"), "card\n");
  writeFileSync(join(d, "plugins/export/main.ts"), "a\n");
  writeFileSync(join(d, "README.md"), "r\n");
  sh(d, "add", "-A"); sh(d, "commit", "-qm", "base");
  sh(d, "checkout", "-qb", "work");
  return d;
};

test("DISC-431 CLI: docs/features with a front-matter scope gates that repo's own folders", () => {
  const d = featuresRepo();
  writeFileSync(join(d, "plugins/export/main.ts"), "b\n"); sh(d, "commit", "-qam", "change");
  const r = run(d);
  assert.equal(r.code, 1);
  assert.deepEqual(r.out.cardGate.missing, [{ feature: "export", card: "docs/features/cards/export.md", modules: ["plugins/export/main.ts"] }]);
});

test("DISC-431 CLI: the docs/features card in the same branch passes; files outside the scope are ignored", () => {
  const d = featuresRepo();
  writeFileSync(join(d, "plugins/export/main.ts"), "b\n"); writeFileSync(join(d, "docs/features/cards/export.md"), "card2\n");
  writeFileSync(join(d, "README.md"), "r2\n"); sh(d, "commit", "-qam", "change");
  assert.equal(run(d).code, 0);
});

test("DISC-431 CLI: a new module in a watched folder with no inventory row fails as unmapped", () => {
  const d = featuresRepo();
  mkdirSync(join(d, "packages/core"), { recursive: true });
  writeFileSync(join(d, "packages/core/index.ts"), "x\n"); sh(d, "add", "-A"); sh(d, "commit", "-qm", "new");
  const r = run(d);
  assert.equal(r.code, 1);
  assert.deepEqual(r.out.cardGate.unmapped, ["packages/core/index.ts"]);
});

test("DISC-431 CLI: deleting docs/features/inventory.md fails like the portfolio one", () => {
  const d = featuresRepo();
  sh(d, "rm", "-q", "docs/features/inventory.md"); sh(d, "commit", "-qm", "drop");
  const r = run(d);
  assert.equal(r.code, 1);
  assert.match(r.out.cardGate.reason, /deletes docs\/features\/inventory\.md/);
});

// 1.224.0 regression (portfolio PR 771): --pr fetched two commits deep, so a PR of more than one commit, or one
// whose base moved on, had no merge base and was refused; on a full clone the fetch also made it shallow.
// Fixture: origin with a few commits of main, a PR of `commits` commits, main moved on, and refs/pull/9/head and
// refs/pull/9/merge as GitHub builds them. The clone is taken before the PR exists, full or one commit deep.
const prRepo = ({ commits, shallow, messages = [] }) => {
  const d = mkdtempSync(join(tmpdir(), "cardgate-pr-"));
  const origin = join(d, "origin.git"), w = join(d, "work"), clone = join(d, "clone");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  const work = repo(); execFileSync("git", ["-C", d, "clone", "-q", "--no-hardlinks", work, w]);
  sh(w, "remote", "set-url", "origin", origin);
  for (let i = 0; i < 3; i++) { writeFileSync(join(w, `n${i}.md`), `${i}\n`); sh(w, "add", "-A"); sh(w, "commit", "-qm", `main ${i}`); }
  sh(w, "push", "-q", "origin", "main");
  execFileSync("git", ["clone", "-q", ...(shallow ? ["--depth", "1"] : []), `file://${origin}`, clone]);
  sh(w, "checkout", "-qb", "pr");
  for (let i = 0; i < commits; i++) {
    writeFileSync(join(w, "src/components/time-circuits.tsx"), `v${i}\n`);
    sh(w, "add", "-A"); sh(w, "commit", "-qm", messages[i] || `pr ${i}`);
  }
  const head = sh(w, "rev-parse", "HEAD");
  sh(w, "push", "-q", "origin", "HEAD:refs/pull/9/head");
  sh(w, "checkout", "-q", "main"); writeFileSync(join(w, "moved.md"), "m\n"); sh(w, "add", "-A"); sh(w, "commit", "-qm", "main moves on");
  sh(w, "push", "-q", "origin", "main");
  sh(w, "merge", "-q", "--no-ff", "-m", "merge", head); sh(w, "push", "-q", "origin", "HEAD:refs/pull/9/merge");
  return { clone, head };
};
const runPr = (clone) => { const r = spawnSync(process.execPath, [cli, "--repo", clone, "--pr", "9"], { encoding: "utf8" }); return { code: r.status, out: JSON.parse(r.stdout).cardGate }; };

for (const shallow of [false, true]) {
  const kind = shallow ? "a shallow clone" : "a full clone";
  test(`--pr on ${kind}: a three-commit PR whose base moved on is read, not refused for a missing merge base`, () => {
    const { clone, head } = prRepo({ commits: 3, shallow });
    const r = runPr(clone);
    assert.equal(r.out.reason, undefined, r.out.reason);
    assert.equal(r.out.head, head);
    assert.deepEqual(r.out.files, ["src/components/time-circuits.tsx"]);
    assert.equal(r.code, 1, "the PR changes a mapped module with no card");
    assert.equal(r.out.missing[0].card, "docs/site/cards/time-circuits.md");
  });
  test(`--pr on ${kind}: \`Card: no change\` in the first of three commits is found`, () => {
    const { clone } = prRepo({ commits: 3, shallow, messages: ["tidy\n\nCard: no change — rename only"] });
    const r = runPr(clone);
    assert.equal(r.code, 0, JSON.stringify(r.out));
    assert.equal(r.out.exempt, "rename only");
  });
}

test("--pr on a full clone leaves it full (the fetch writes no .git/shallow)", () => {
  const { clone } = prRepo({ commits: 2, shallow: false });
  runPr(clone);
  assert.equal(sh(clone, "rev-parse", "--is-shallow-repository"), "false");
});
