import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { check } from "./repo-clean-check.mjs";

function repo(baseFiles, changeFiles) {
  const d = mkdtempSync(join(tmpdir(), "repo-clean-"));
  const git = (...a) => execFileSync("git", ["-C", d, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" });
  const put = (files) => { for (const [p, c] of Object.entries(files)) { mkdirSync(dirname(join(d, p)), { recursive: true }); writeFileSync(join(d, p), c); } git("add", "-A"); };
  git("init", "-q", "-b", "main");
  put({ "package.json": "{}", ...baseFiles }); git("commit", "-q", "-m", "base");
  git("checkout", "-q", "-b", "work");
  put(changeFiles); git("commit", "-q", "-m", "change");
  return d;
}
const rules = (r) => r.findings.map((f) => `${f.rule}:${f.path}`).sort();
const run = (b, c, o = {}) => check({ repo: repo(b, c), baseRef: "main", head: "work", ...o });

test("a change that adds source and a used module is clean", () => {
  const r = run({}, { "src/lib/price.ts": "export const p = 1;", "src/app/page.tsx": 'import { p } from "../lib/price";' });
  assert.deepEqual(r.findings, []);
  assert.equal(r.ok, true);
});

test("evidence, a large binary, a root probe and a handover are each named", () => {
  const r = run({}, {
    "audits/captures/home.png": "x",
    "docs/walkthrough.mp4": Buffer.alloc(1024 * 1024 + 1),
    "public/hero.mp4": Buffer.alloc(1024 * 1024 + 1),
    "_hyd.mjs": "1",
    "HANDOVER.md": "notes",
  });
  assert.deepEqual(rules(r), ["evidence:audits/captures/home.png", "handover:HANDOVER.md", "large-binary:docs/walkthrough.mp4", "root-probe:_hyd.mjs"]);
});

test("a module only its own test imports is named; one a page imports is not", () => {
  const r = run({}, {
    "src/components/glow-card.tsx": "export const GlowCard = 1;",
    "src/components/glow-card.test.tsx": 'import { GlowCard } from "./glow-card";',
    "src/components/nav.tsx": "export const Nav = 1;",
    "src/app/layout.tsx": 'import { Nav } from "@/components/nav";',
  });
  assert.deepEqual(rules(r), ["test-only-module:src/components/glow-card.tsx"]);
});

test("a build entry point named by path in a build file is not a test-only module", () => {
  const r = run({}, { "plugins/a/src/ui/main.ts": "export {};", "plugins/a/build.mjs": 'build({ entryPoints: ["src/ui/main.ts"] });' });
  assert.deepEqual(r.findings, []);
});

test("the change mode ignores what main already had; --tree lists it", () => {
  const files = [{ "evidence/old.png": "x", "README.md": "# Site\nHow to run it." }, { "src/a.ts": "1" }];
  assert.deepEqual(run(...files).findings, []);
  assert.deepEqual(rules(run(...files, { tree: true })), ["evidence:evidence/old.png"]);
});

test("a starter README is a finding on any change", () => {
  const r = run({ "README.md": "This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](x)." }, { "src/a.ts": "1" });
  assert.deepEqual(rules(r), ["boilerplate-readme:README.md"]);
});

test(".repo-clean.json allows a path by rule and glob", () => {
  const r = run({}, { "tests/captures/baseline.png": "x", "evidence/run.png": "x", ".repo-clean.json": JSON.stringify({ allow: { evidence: ["tests/captures/**"] } }) });
  assert.deepEqual(rules(r), ["evidence:evidence/run.png"]);
});

test("the vault keeps its evidence; a root probe is still named there", () => {
  const r = run({ "fleet/rulings/a.md": "x" }, { "projects/x/evidence/shot.png": "x", "HANDOVER.md": "x", "_probe.mjs": "1" });
  assert.deepEqual(rules(r), ["root-probe:_probe.mjs"]);
});

test("a shipped asset folder that happens to be called screenshots is not evidence", () => {
  const r = run({}, { "public/screenshots/app.png": "x", "src/screenshots/list.png": "x", "evidence/assets/shot.png": "x" });
  assert.deepEqual(rules(r), ["evidence:evidence/assets/shot.png", "evidence:src/screenshots/list.png"]);
});
