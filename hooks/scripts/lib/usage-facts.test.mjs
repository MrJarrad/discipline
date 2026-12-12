// usage-facts: other plugins' skills beside the Discipline skill that owns the job (DISC-477), and the catalog each row carries (DISC-478).
// Run: node --test hooks/scripts/lib/usage-facts.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { catalogOf, categoriesOf, twinOf, usageFacts, registeredHooks } from "./usage-facts.mjs";
import { mismatch } from "../../bin/usage-log-gate.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const hooksJson = JSON.parse(readFileSync(join(ROOT, "hooks", "hooks.json"), "utf8"));
const use = (id, name, input) => ({ type: "assistant", timestamp: "2026-12-11T08:01:00Z", message: { id: `m_${id}`, content: [{ type: "tool_use", id, name, input }] } });
const result = (id, content, is_error = false) => ({ type: "user", timestamp: "2026-12-11T08:01:01Z", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] } });
function transcript(events) {
  const path = join(mkdtempSync(join(tmpdir(), "uf-")), "11111111-2222-3333-4444-555555555555.jsonl");
  writeFileSync(path, events.map((e) => JSON.stringify(e)).join("\n") + "\n");
  return path;
}

test("a skill from another plugin or the harness is recorded with the Discipline skill that owns the job; Discipline's own stay in skills", () => {
  const path = transcript([
    { type: "user", timestamp: "2026-12-11T08:00:00Z", message: { content: "<message trigger=\"true\" from=\"human\" trust=\"principal\" id=\"cmsg_A\">use /design:design-critique on this</message>" } },
    use("a", "Skill", { skill: "discipline:routing" }), result("a", "body"),
    use("b", "Skill", { skill: "design:design-critique" }), result("b", "body"),
    use("c", "Skill", { skill: "engineering:debug" }), result("c", "Error: unknown skill", true),
    use("d", "Skill", { skill: "simplify" }), result("d", "body"),
    use("e", "Skill", { skill: "run" }), result("e", "body"),
  ]);
  const f = usageFacts(path, { hooksJson, pluginRoot: ROOT });
  assert.deepEqual(f.skills.map((s) => s.skill), ["routing"]);
  assert.deepEqual(f.otherSkills.map((s) => [s.skill, s.loaded, s.twin]), [
    ["design:design-critique", true, "design-review"], ["engineering:debug", false, "diagnosing-bugs"], ["simplify", true, "code-minimalism"], ["run", true, ""]]);
  assert.equal(f.otherSkills[0].how, "asked", "his words name it");
});

test("every twin names a Discipline skill that exists, and a twin is never a Discipline skill itself", () => {
  const dirs = new Set(readdirSync(join(ROOT, "skills")).filter((d) => existsSync(join(ROOT, "skills", d, "SKILL.md"))));
  const twins = JSON.parse(readFileSync(join(ROOT, "hooks", "scripts", "lib", "skill-twins.json"), "utf8"));
  for (const [other, own] of Object.entries(twins)) { assert.ok(dirs.has(own), `${other} -> ${own} is not a skill`); assert.ok(!other.startsWith("discipline:"), other); }
  assert.equal(twinOf("design:design-critique"), "design-review");
  assert.equal(twinOf("nothing:here"), "");
});

test("the catalog is read from this copy of the plugin: every skills/ folder and every registered hook", () => {
  const c = catalogOf(hooksJson, ROOT);
  const dirs = readdirSync(join(ROOT, "skills")).filter((d) => existsSync(join(ROOT, "skills", d, "SKILL.md"))).sort();
  assert.deepEqual(c.skills, dirs);
  assert.deepEqual(c.hooks, registeredHooks(hooksJson).map((h) => ({ name: h.name, event: h.event })));
  assert.ok(c.skills.includes("merge-review") && c.hooks.some((h) => h.name === "board-stop"), "board-stop was missing from the catalog that went stale at 1.242.0");
  assert.deepEqual(catalogOf(hooksJson, join(tmpdir(), "no-such-plugin")).skills, []);
});

test("every skill sits in exactly one category, every category names only skills that exist, and the row carries them in order", () => {
  const dirs = readdirSync(join(ROOT, "skills")).filter((d) => existsSync(join(ROOT, "skills", d, "SKILL.md"))).sort();
  const cats = categoriesOf(ROOT);
  const named = cats.flatMap((c) => c.skills);
  assert.deepEqual([...named].sort(), dirs, "a skill with no category, a category naming a missing skill, or a skill in two");
  assert.equal(new Set(named).size, named.length);
  assert.deepEqual(cats.map((c) => c.name), ["Plan", "Research", "Design", "Build", "Review and ship", "Run the system"]);
  assert.deepEqual(catalogOf(hooksJson, ROOT).categories, cats);
  assert.deepEqual(categoriesOf(join(tmpdir(), "no-such-plugin")), []);
  const readme = readFileSync(join(ROOT, "README.md"), "utf8");
  for (const c of cats) assert.ok(readme.includes(`**${c.name}** — ${c.skills.map((s) => `\`${s}\``).join(" · ")}`), `README lists ${c.name} as skill-categories.json does`);
});

test("the row carries the catalog, and a written row that drops other skills or the catalog is not accepted", () => {
  const path = transcript([use("a", "Skill", { skill: "engineering:debug" }), result("a", "body")]);
  const want = usageFacts(path, { hooksJson, pluginRoot: ROOT });
  assert.ok(want.catalog.skills.length >= 40 && want.catalog.hooks.length > 15);
  assert.equal(mismatch(want, want), "");
  assert.match(mismatch({ ...want, otherSkills: [] }, want), /otherSkills/);
  assert.match(mismatch({ ...want, catalog: { skills: [], hooks: [] } }, want), /catalog/);
  assert.match(mismatch({ ...want, catalog: undefined }, want), /catalog/);
});
