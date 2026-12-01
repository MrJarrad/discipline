// 1.162.0: DISC-223 (four skill updates, s43 operator answers) and DISC-224
// (lighter session start). Each rule's text is asserted verbatim at its one home;
// the scripts are tested beside themselves.
// Run: node --test hooks/scripts/session51-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readLoaded } from "./skill-text.mjs"; // a SKILL.md path reads as the loaded skill: body + linked references

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(root, p);
const flat = (p) => read(p).replace(/\s+/g, " ");

test("DISC-223.1: equal items go in one list — HOUSE-VOICE rule 8, with its DO/DON'T", () => {
  const s = flat("skills/brand-voice/references/HOUSE-VOICE.md");
  assert.ok(s.includes("8. **Equal items go in one list.**"));
  assert.ok(s.includes("Things the copy means as equals sit side by side in one list, never one of them in a clause trailing after the rest."));
  const d = flat("skills/brand-voice/references/DOS-AND-DONTS.md");
  assert.ok(d.includes("| Hang one of a set of equals off the end in a trailing clause | Rule 8: it reads as an afterthought |"));
});

test("DISC-223.2: feel questions use the operator's own references — grilling § Feel questions", () => {
  const s = flat("skills/grilling/SKILL.md");
  assert.ok(s.includes("**The references are the operator's own**: a capture, site, Figma frame or recording he gave or named, never an analogy the thread invents"));
  assert.ok(s.includes("(*\"like the paper curve on Gil's profile page, or the React Bits Flying Posters?\"*)"));
  assert.ok(!s.includes("stone dropped in a pond"), "the invented-analogy example is gone");
  assert.ok(s.includes("HB-287 r1, 2026-10-31: \"a trampoline isn't the right reference for this\""));
});

test("DISC-223.3: Figma spec text goes through figma.spec only — one home in LANES-AND-TOOLS", () => {
  const l = flat("skills/capture-figma/references/LANES-AND-TOOLS.md");
  assert.ok(l.includes("| Spec text | `use_figma` with `figma.spec.getContent` to read, `figma.spec.editContent` to write (each call all-or-none; re-read after a write) | everything: REST and the other MCP reads do not return spec text |"));
  assert.ok(flat("skills/capture-figma/SKILL.md").includes("Mechanics: [LANES-AND-TOOLS.md](references/LANES-AND-TOOLS.md) § No-export jobs."), "SKILL points at the one home");
});

test("DISC-224 A: records-only vault PRs are proven by vault-pr-files, names only — HARD-RULES 6", () => {
  const s = flat("skills/routing/references/HARD-RULES.md");
  assert.ok(s.includes("a MrJarrad/jhd-vault PR passes only when it is shown records-only: by `node <plugin>/hooks/scripts/vault-pr-files.mjs --vault <vault> --pr <n>` (names only, bound to the head; use this; `<plugin>` as an absolute path, the one the gate's refusal prints) or by `get_files` reads"));
});

test("DISC-226: a paragraph follows the pattern first, the ruled-out openers after — HOUSE-VOICE, prompt-craft pointer", () => {
  const s = flat("skills/brand-voice/references/HOUSE-VOICE.md");
  assert.ok(s.includes("## Writing a paragraph — the pattern"));
  assert.ok(s.includes("Write from the person's own approach and perspective, stated plainly, never a broad declaration about design or belief."));
  assert.ok(s.includes("1. **Name the concepts** the paragraph has to carry."));
  assert.ok(s.includes("2. **Find how they relate**: what leads to what. Reordering the same ideas is not a resolution."));
  assert.ok(s.includes("3. **Write one point of view** that holds them, in the order perspective, how the work is done, what that makes possible."));
  assert.ok(s.includes("4. **Build toward the most distinctive idea**, so the paragraph ends on it."));
  assert.ok(s.includes("A tone reference (a site, a page) is read for its qualities, such as direct, purpose-led, personal but considered, naturally structured, never for its wording."));
  const i = s.indexOf("## Writing a paragraph — the pattern"), ex = s.indexOf("What the pattern rules out", i);
  assert.ok(ex > s.indexOf("4. **Build toward the most distinctive idea**", i), "the ruled-out examples come after the pattern");
  assert.ok(s.slice(ex).includes("\"I believe\"") && s.slice(ex).includes("\"good design\""));
  assert.ok(flat("skills/prompt-craft/SKILL.md").includes("A copy brief points at `brand-voice` HOUSE-VOICE § Writing a paragraph — the pattern"));
});

test("release: 1.163.0 has its CHANGED.txt entry with the encoded line", () => {
  const entry = read("CHANGED.txt").split("\n\n").find((e) => e.startsWith("1.163.0 — "));
  assert.ok(entry);
  assert.ok(entry.includes("encoded: 1.163.0 — s44 parent lessons 1–6."));
});
