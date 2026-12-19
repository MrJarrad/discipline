// DISC-399: a vault-side card set (ht-, dc-, ds-, hb- cards) is checked mechanically, as the portfolio's cards are.
// Seams: the pure checks (audit, changeCheck, parseInventory, tokenMatcher) and the CLI over real temp git repos.
// Run: node --test hooks/scripts/vault-card-check.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { audit, claim, changeCheck, parseInventory, parseChecked, tokenMatcher, cardName, SECTIONS } from "./vault-card-check.mjs";

const cli = join(dirname(fileURLToPath(import.meta.url)), "vault-card-check.mjs");
const card = (name, checked = "ds-repo abc1234") => `---\nname: ${name}\nchecked: ${checked}\n---\n# Card\n\n${SECTIONS.map((s) => `## ${s}\n\nx\n`).join("\n")}`;
const INVENTORY = [
  "## Source", "", "| File | Card |", "| --- | --- |",
  "| `badge.tsx` | [[ds-card-badge]] |",
  "| `action.tsx`, `action-group.tsx` | [[ds-card-action]] |",
  "| `icons/` | [[ds-card-badge]], [[ds-card-action]] |",
  "| `loader*.css` | [[ds-card-action]] |",
].join("\n");

test("an inventory row claims its backticked tokens for the cards it links", () => {
  const rows = parseInventory(INVENTORY);
  assert.deepEqual(rows[1], { tokens: ["action.tsx", "action-group.tsx"], cards: ["ds-card-action"] });
  assert.deepEqual(rows[2].cards, ["ds-card-badge", "ds-card-action"]);
});

test("a token matches by directory, basename, extensionless name, suffix and glob", () => {
  assert.ok(tokenMatcher("icons/")("src/icons/arrow.tsx"));
  assert.ok(tokenMatcher("badge.tsx")("src/badge.tsx"));
  assert.ok(tokenMatcher("commit-gate")("hooks/bin/commit-gate.mjs"));
  assert.ok(tokenMatcher("hooks/bin/x.mjs")("hooks/bin/x.mjs"));
  assert.ok(tokenMatcher("loader*.css")("src/loader-dark.css"));
  assert.ok(!tokenMatcher("badge.tsx")("src/badge-extra.tsx"));
  assert.ok(!tokenMatcher("action.tsx")("src/reaction.tsx"));
});

test("a row under a heading that names another repo claims nothing in this one", () => {
  const inv = ["## Plugins (`figma-plugins/handoff/`)", "| `src/`, `ui.html` | [[ht-card-plugin]] |", "## Module index", "| `cli.mjs` | [[ht-card-validate]] |"].join("\n");
  const rows = parseInventory(inv, ["figma-plugins"]);
  assert.deepEqual(rows[0], { tokens: [], cards: ["ht-card-plugin"], other: true });
  const claimed = claim(["src/brief.mjs", "src/cli.mjs", "src/new.mjs"], rows);
  assert.deepEqual([...claimed], [["src/brief.mjs", []], ["src/cli.mjs", ["ht-card-validate"]], ["src/new.mjs", []]]);
  assert.deepEqual(audit({ cards: {}, inventory: inv, files: ["src/new.mjs"], other: ["figma-plugins"] }).unclaimed, ["src/new.mjs"]);
});

test("checked stamps read repo and sha pairs, prose ignored", () => {
  assert.deepEqual(parseChecked("handoff-css e9166b1 · figma-plugins 7e5099a"), [{ repo: "handoff-css", sha: "e9166b1" }, { repo: "figma-plugins", sha: "7e5099a" }]);
  assert.deepEqual(parseChecked("discipline 634c2b6 (1.209.0 + #272, #273)"), [{ repo: "discipline", sha: "634c2b6" }]);
  assert.deepEqual(parseChecked("<repo> <short sha>"), []);
  assert.equal(cardName("projects/x/features/ds-card-badge.md"), "ds-card-badge");
  assert.equal(cardName("ds-card-template.md"), null);
});

const cards = { "ds-card-badge": card("b"), "ds-card-action": card("a") };

test("audit: a complete set that claims every file passes", () => {
  const v = audit({ cards, inventory: INVENTORY, files: ["src/badge.tsx", "src/action.tsx", "src/icons/a.tsx", "src/loader-x.css"] });
  assert.deepEqual([v.structure, v.unclaimed], [[], []]);
});

test("audit: a code file no inventory row claims is named", () => {
  const v = audit({ cards, inventory: INVENTORY, files: ["src/badge.tsx", "src/new-thing.tsx"] });
  assert.deepEqual(v.unclaimed, ["src/new-thing.tsx"]);
});

test("audit: a card with a missing section, no stamp, or no inventory row is named; so is a phantom inventory card", () => {
  const thin = "---\nname: t\nchecked: <repo> <short sha>\n---\n## Summary\n";
  const v = audit({ cards: { ...cards, "ds-card-thin": thin }, inventory: INVENTORY + "\n| `ghost.ts` | [[ds-card-ghost]] |", files: [] });
  const problems = v.structure.map((s) => `${s.card}: ${s.problem}`);
  assert.ok(problems.some((p) => p.startsWith("ds-card-thin: no `checked:")));
  assert.ok(problems.some((p) => p.startsWith("ds-card-thin: missing sections: How it behaves now")));
  assert.ok(problems.includes("ds-card-thin: in no inventory row (the card owns no code)"));
  assert.ok(problems.includes("ds-card-ghost: named in the inventory but the card file does not exist"));
});

test("change: a changed file whose card is not in the vault diff is a miss naming file and card", () => {
  const v = changeCheck({ files: ["src/badge.tsx"], rows: parseInventory(INVENTORY), vaultFiles: ["projects/x/notes.md"] });
  assert.equal(v.ok, false);
  assert.deepEqual(v.missing, [{ card: "ds-card-badge", modules: ["src/badge.tsx"] }]);
});

test("change: the same change with its card in the vault diff passes; a shared dir needs both cards", () => {
  const rows = parseInventory(INVENTORY);
  assert.equal(changeCheck({ files: ["src/badge.tsx"], rows, vaultFiles: ["projects/jhd-design-system/features/ds-card-badge.md"] }).ok, true);
  const v = changeCheck({ files: ["src/icons/a.tsx"], rows, vaultFiles: ["features/ds-card-badge.md"] });
  assert.deepEqual(v.missing.map((m) => m.card), ["ds-card-action"]);
});

test("change: an unclaimed new file fails even with an exemption; an exemption passes a claimed one", () => {
  const rows = parseInventory(INVENTORY);
  assert.equal(changeCheck({ files: ["src/new.tsx"], rows, vaultFiles: [], exempt: "typo" }).ok, false);
  const v = changeCheck({ files: ["src/badge.tsx"], rows, vaultFiles: [], exempt: "comment only" });
  assert.deepEqual([v.ok, v.exempt], [true, "comment only"]);
});

/* CLI over real temp repos: a vault with a design-system feature set, a code clone with two commits. */
const sh = (cwd, ...a) => execFileSync("git", ["-C", cwd, "-c", "user.email=t@t", "-c", "user.name=t", ...a], { encoding: "utf8" }).trim();
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "vcc-"));
  const vault = join(root, "vault"), code = join(root, "jhd-design-system");
  const fdir = join(vault, "projects", "jhd-design-system", "features");
  mkdirSync(fdir, { recursive: true }); mkdirSync(join(code, "src"), { recursive: true });
  writeFileSync(join(code, "src", "badge.tsx"), "a"); writeFileSync(join(code, "src", "action.tsx"), "a");
  sh(code, "init", "-q", "-b", "main"); sh(code, "add", "."); sh(code, "commit", "-qm", "init");
  const sha = sh(code, "rev-parse", "--short", "HEAD");
  const stamp = `jhd-design-system ${sha}`;
  writeFileSync(join(fdir, "ds-inventory.md"), "# inv\n\n| File | Card |\n| --- | --- |\n| `badge.tsx` | [[ds-card-badge]] |\n| `action.tsx` | [[ds-card-action]] |\n");
  writeFileSync(join(fdir, "ds-card-badge.md"), card("b", stamp)); writeFileSync(join(fdir, "ds-card-action.md"), card("a", stamp));
  return { vault, code, sha };
}
const run = (...a) => { const r = spawnSync(process.execPath, [cli, ...a], { encoding: "utf8" }); return { status: r.status, v: JSON.parse(r.stdout || "{}").vaultCardCheck }; };

test("CLI audit: a clean set passes, then a new unclaimed file and a stale card are caught", () => {
  const { vault, code } = fixture();
  const args = ["audit", "--vault", vault, "--project", "ds", "--repo", `jhd-design-system=${code}`];
  assert.equal(run(...args).status, 0);
  writeFileSync(join(code, "src", "badge.tsx"), "b"); writeFileSync(join(code, "src", "toast.tsx"), "t");
  sh(code, "add", "."); sh(code, "commit", "-qm", "more");
  const r = run(...args);
  assert.equal(r.status, 1);
  assert.deepEqual(r.v.unclaimed, ["src/toast.tsx"]);
  assert.deepEqual(r.v.stale.map((s) => [s.card, s.files]), [["ds-card-badge", ["src/badge.tsx"]]]);
});

test("CLI audit: stale cards are listed but pass unless --fail-stale", () => {
  const { vault, code } = fixture();
  writeFileSync(join(code, "src", "badge.tsx"), "b"); sh(code, "add", "."); sh(code, "commit", "-qm", "edit");
  const args = ["audit", "--vault", vault, "--project", "ds", "--repo", `jhd-design-system=${code}`];
  assert.equal(run(...args).status, 0);
  assert.equal(run(...args, "--fail-stale").status, 1);
});

test("CLI change: a code range without its card fails, with the card in the vault diff passes, the escape passes", () => {
  const { vault, code } = fixture();
  writeFileSync(join(code, "src", "badge.tsx"), "b"); sh(code, "add", "."); sh(code, "commit", "-qm", "edit badge");
  const base = "HEAD~1", args = ["change", "--vault", vault, "--project", "ds", "--repo", `jhd-design-system=${code}`, "--base", base, "--head", "HEAD"];
  const bad = run(...args, "--vault-files", "projects/x/other.md");
  assert.equal(bad.status, 1);
  assert.deepEqual(bad.v.missing, [{ card: "ds-card-badge", modules: ["src/badge.tsx"] }]);
  assert.equal(run(...args, "--vault-files", "projects/jhd-design-system/features/ds-card-badge.md").status, 0);
  writeFileSync(join(code, "src", "action.tsx"), "b"); sh(code, "add", "."); sh(code, "commit", "-qm", "tidy\n\nCard: no change — comment only");
  const ex = run("change", "--vault", vault, "--project", "ds", "--repo", `jhd-design-system=${code}`, "--base", "HEAD~1", "--head", "HEAD", "--vault-files", "x.md");
  assert.deepEqual([ex.status, ex.v.exempt], [0, "comment only"]);
});

test("change: a deleted file needs no inventory row; a deleted file a row still claims still names its card", () => {
  const rows = parseInventory(INVENTORY);
  const gone = changeCheck({ files: ["src/old.tsx"], deleted: ["src/old.tsx"], rows, vaultFiles: [] });
  assert.deepEqual([gone.ok, gone.unmapped], [true, []]);
  const claimed = changeCheck({ files: ["src/badge.tsx"], deleted: ["src/badge.tsx"], rows, vaultFiles: [] });
  assert.deepEqual(claimed.missing, [{ card: "ds-card-badge", modules: ["src/badge.tsx"] }]);
});

test("CLI change (DISC-562): deleting a file whose row the paired vault change already removed passes", () => {
  const { vault, code } = fixture();
  const inv = join(vault, "projects", "jhd-design-system", "features", "ds-inventory.md");
  writeFileSync(inv, "# inv\n\n| File | Card |\n| --- | --- |\n| `badge.tsx` | [[ds-card-badge]] |\n");
  sh(code, "rm", "-q", "src/action.tsx"); sh(code, "commit", "-qm", "retire action");
  const r = run("change", "--vault", vault, "--project", "ds", "--repo", `jhd-design-system=${code}`, "--base", "HEAD~1", "--head", "HEAD", "--vault-files", "projects/jhd-design-system/features/ds-inventory.md");
  assert.deepEqual([r.status, r.v.unmapped], [0, []]);
});

test("CLI: bad usage exits 2", () => {
  assert.equal(spawnSync(process.execPath, [cli, "audit"], { encoding: "utf8" }).status, 2);
});
