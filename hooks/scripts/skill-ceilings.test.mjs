// Word budgets. Every rule a session reads costs attention on every turn it is loaded, and a long file is read as a
// summary of itself. So each budgeted file only shrinks: a new rule fits under its file's number by retiring or
// shortening another (skill-authoring § Lesson intake). Raising a number is a scope call, recorded as one line beside it
// with the rule it carries; the history of earlier numbers is git log, never a comment here.
//
// Bodies are measured without YAML frontmatter: the frontmatter is the trigger surface and is pinned separately below.
// A skill under a ceiling must have a references/ directory holding what left the body (offload, never deletion).
// Run: node --test hooks/scripts/skill-ceilings.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(repo, p), "utf8");

// Body = everything after the closing `---` of the YAML frontmatter. Word count
// matches `wc -w`: whitespace-delimited runs.
export const bodyWords = (text) => {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(text);
  const body = match ? text.slice(match[0].length) : text;
  return body.split(/\s+/).filter(Boolean).length;
};

// One row per ceilinged skill. 1.79.0 dispatch 2 sets the first two; the rest of
// W4 item 3 appends here rather than starting a second list.
// `skill` is a folder under skills/.
const pathsFor = (skill) =>
  ({ doc: `skills/${skill}/SKILL.md`, references: join(repo, "skills", skill, "references"), link: /\]\((references\/[A-Za-z0-9._-]+\.md)\)/g, resolve: (rel) => join(repo, "skills", skill, rel) });

const CEILINGS = [
  { skill: "capture-figma", ceiling: 1324, before: 9578 },
  { skill: "routing", ceiling: 1492, before: 3254 },
  { skill: "motion", ceiling: 1040, before: 5552 },
  { skill: "wrap", ceiling: 1031, before: 3115 },
  { skill: "merge-review", ceiling: 1814, before: 2017 },
  { skill: "markup-standard", ceiling: 1200, before: 2778 },
  // vault-write 1234 -> 1236 (2026-11-29 vault-PR review rule, measured with bodyWords): the one "merge your own, no reviewer" clause is now "records merge themselves; text agents follow needs a reviewer, HARD-RULES 6" (+2 words, no rule added or retired).
  // vault-write 1236 -> 1264 (2026-11-30, DISC-422 release): last step starts every project's "Refresh vault mirror" task once a write reaches vault main (coordinator request; one rule added).
  { skill: "vault-write", ceiling: 1264, before: 2394 },
  { skill: "banana", ceiling: 1200, before: 2273 },
  { skill: "nextjs", ceiling: 1200, before: 2082 },
  { skill: "prompt-craft", ceiling: 1200, before: 1811 },
  { skill: "issue-triage", ceiling: 1200, before: 1693 },
  { skill: "handoff-to-code", ceiling: 1500, before: 4122 }, // byte copy of handoff-css: trimmed there, re-vendored here
];

for (const { skill, ceiling, before } of CEILINGS) {
  const { doc, references, link, resolve } = pathsFor(skill);

  test(`${skill} stays under its ${ceiling}-word body ceiling`, () => {
    const count = bodyWords(read(doc));
    assert.ok(count <= ceiling, `${doc} body is ${count} words; the ceiling is ${ceiling}`);
  });

  test(`${skill} offloaded rather than deleted — it has references to point at`, () => {
    assert.ok(existsSync(references), `${references} must exist — a ceiling is met by offload, not deletion`);
    const files = readdirSync(references).filter((f) => f.endsWith(".md"));
    assert.ok(files.length > 0, `${references} carries no markdown`);
    // The material that left the body has to be somewhere: the whole references/ dir belongs to the skill.
    const referenceWords = files.reduce((sum, f) => sum + bodyWords(readFileSync(join(references, f), "utf8")), 0);
    assert.ok(
      referenceWords > ceiling / 2,
      `${references} holds only ${referenceWords} words for ${skill} — the ${before}-word original did not land here`,
    );
  });

  test(`every references/ link ${skill} names resolves`, () => {
    const dead = [...read(doc).matchAll(link)].map((m) => m[1]).filter((rel) => !existsSync(resolve(rel)));
    assert.deepEqual(dead, [], `${skill} points at missing references: ${dead.join(", ")}`);
  });
}

// Ratchet ceilings: every body held at its measured size, none over 1,500 words (DISC-351 s8 moved the
// branch-only sections into each skill's references/). A new rule fits by retiring one.
const RATCHETS = [
  { skill: "capture-website", ceiling: 1455 },
  { skill: "media-loading", ceiling: 1392 },
  { skill: "model-routing", ceiling: 1448 },
  { skill: "present-for-review", ceiling: 1189 }, // +3: the pointer to § Communication forms
  { skill: "release-deploy", ceiling: 1456 },
  { skill: "qa-acceptance", ceiling: 1441 },
  { skill: "cloud-dispatch", ceiling: 1315 },
  { skill: "grilling", ceiling: 1420 },
  { skill: "webapp-testing", ceiling: 1337 },
  { skill: "dispatch-brief", ceiling: 1372 },
  { skill: "diagnosing-bugs", ceiling: 1320 },
  { skill: "brand-voice", ceiling: 1412 },
];

for (const { skill, ceiling } of RATCHETS) {
  test(`${skill} stays under its ${ceiling}-word ratchet ceiling`, () => {
    const doc = `skills/${skill}/SKILL.md`;
    const count = bodyWords(read(doc));
    assert.ok(count <= ceiling, `${doc} body is ${count} words; the ratchet ceiling is ${ceiling} — fit a new rule by retiring one`);
  });
}

// The description is the trigger surface. Claude Code lists skills in a character budget of 1% of the
// context window and, when the list overflows, "drops descriptions starting with the skills you invoke
// least" (https://code.claude.com/docs/en/skills; DISC-351 finding 6), so a dropped skill has no trigger
// words in context at all. The budget is shared with every other installed plugin, so no number here can
// promise nothing is dropped: these checks hold this plugin's share small and keep the words that make
// each skill fire, so length is never bought out of the trigger.
export const DESCRIPTION_CHARS = 300;
// This plugin's listing lines (`- discipline:<name>: <description>`), held at measured size: only shrinks.
// 11787 -> 11986: the status-board skill's listing line (operator 2026-11-29: project sessions build and update their own boards).
// 11986 -> 12273: the merge-review skill's listing line (roles retired 2026-11-30; the six agent descriptions left the Agent tool's roster, so the model's total listing shrinks).
export const LISTING_CHARS = 12273;

// skill -> phrases that must survive in its description, case-insensitive.
export const TRIGGER_PHRASES = {
  "agent-ops": ["skill", "agent charter", "eval gate"],
  "architect-systems": ["services, packages or modules", "dependency cycle"],
  "audit-build": ["the blocks are off", "visual sign-off", "diagnosing-bugs"],
  "banana": ["generate an image", "design a logo"],
  "brand-voice": ["page titles", "microcopy", "error messages"],
  "capture-figma": ["match the figma", "figma.com"],
  "capture-motion-source": ["Jitter", "Lottie", "animation"],
  "capture-website": ["look at this site", "design reference", "capture-figma"],
  "cloud-dispatch": ["Claude cloud", "helper session"],
  "code-minimalism": ["abstraction", "more code than the task needs"],
  "define-terms": ["two words name one idea", "just to be clear", "which part do you mean", "feedback row naming a part"],
  "design-craft": ["make it look right", "polish this UI"],
  "design-modules": ["how should we structure this", "where does this logic live", "interface"],
  "design-review": ["review the experience", "user-test this"],
  "design-system": ["JHD web UI", "tokens"],
  "diagnosing-bugs": ["still broken", "intermittent", "flickers", "audit-build"],
  "discover-scope": ["new concept", "I'd like to explore"],
  "dispatch-brief": ["dispatch prompt"],
  "doc-formats": ["SCOPE", "DOCUMENTATION"],
  "grilling": ["grill this", "acceptance criteria"],
  "handoff-to-code": ["design-system-handoff.json companion", "Load it first", "Figma link to export", "consume or build from the handoff", "export says", "brownfield"],
  "issue-triage": ["there are discrepancies", "I noticed some issues"],
  "markup-standard": ["HTML", "alt text"],
  "media-loading": ["images or video", "blank"],
  "model-routing": ["model", "effort"],
  "motion": ["animation feels off", "easing"],
  "new-product": ["new app in the fleet"],
  "nextjs": ["Next.js", "App Router"],
  "ops-inbox": ["what's on my plate", "draft my standup"],
  "status-board": ["Status Board", "board comment"],
  "pause-resume": ["pause", "pick up where we left off"],
  "present-for-review": ["preview link", "send him the link", "present it"],
  "prompt-craft": ["task prompt", "brief"],
  "prototype": ["quick concept", "throwaway"],
  "qa-acceptance": ["acceptance criterion", "ready to ship"],
  "quality": ["done", "good enough to ship"],
  "release-deploy": ["deploying", "rollback"],
  "research-synthesis": ["research", "compare A vs B"],
  "routing": ["thread start", "who handles it"],
  "shape-stress": ["is the plan ready", "stress-testing"],
  "skill-authoring": ["editing a skill", "fails to fire"],
  "skill-review": ["adopt", "worth installing"],
  "summarise-meeting": ["meeting transcript"],
  "test-first": ["TDD", "failing test"],
  "vault-recall": ["vault", "earlier decisions"],
  "vault-write": ["vault", "decision", "ruling"],
  "verify-finding": ["does X exist", "what calls Y"],
  "webapp-testing": ["Playwright", "screenshot"],
  "wrap": ["wrap up", "close out", "hand over", "ending a coordination session"],
  "merge-review": ["ready to merge", "check before shipping"],
};

// The frontmatter `description:` value, plain, quoted or folded, as one line of text.
export const descriptionOf = (text) => {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (!fm) return null;
  const lines = fm[1].split(/\r?\n/);
  const i = lines.findIndex((l) => /^description:/.test(l));
  if (i === -1) return null;
  let value = lines[i].replace(/^description:\s*/, "");
  if (/^[>|][-+]?$/.test(value)) {
    const block = [];
    for (const l of lines.slice(i + 1)) {
      if (!/^\s+\S/.test(l)) break;
      block.push(l.trim());
    }
    value = block.join(" ");
  } else if (value.startsWith('"')) {
    value = JSON.parse(value);
  } else if (value.startsWith("'")) {
    value = value.slice(1, -1).replace(/''/g, "'");
  }
  return value.replace(/\s+/g, " ").trim();
};

const skillDocs = () =>
  readdirSync(join(repo, "skills"))
    .filter((n) => existsSync(join(repo, "skills", n, "SKILL.md")))
    .map((n) => ({ key: n, doc: `skills/${n}/SKILL.md` }));

test(`every skill description fits in ${DESCRIPTION_CHARS} characters`, () => {
  const over = skillDocs()
    .map(({ key, doc }) => ({ key, length: (descriptionOf(read(doc)) ?? "").length }))
    .filter(({ length }) => length > DESCRIPTION_CHARS);
  assert.deepEqual(over, [], `descriptions over ${DESCRIPTION_CHARS} characters`);
});

test(`the plugin's skill listing stays within ${LISTING_CHARS} characters`, () => {
  // One listing line per skill, as Claude Code prints it: prefix, name, description, newline.
  const total = skillDocs().reduce((sum, { key, doc }) => sum + `- discipline:${key}: ${descriptionOf(read(doc)) ?? ""}`.length + 1, 0);
  assert.ok(total <= LISTING_CHARS, `the plugin's listing lines total ${total} characters; its share is ${LISTING_CHARS}`);
});

test("every skill keeps its pinned trigger phrases", () => {
  const docs = skillDocs();
  const unpinned = docs.filter(({ key }) => !TRIGGER_PHRASES[key]).map(({ key }) => key);
  assert.deepEqual(unpinned, [], "every skill carries a trigger-phrase pin");
  const lost = [];
  for (const { key, doc } of docs) {
    const description = (descriptionOf(read(doc)) ?? "").toLowerCase();
    for (const phrase of TRIGGER_PHRASES[key] ?? []) {
      if (!description.includes(phrase.toLowerCase())) lost.push(`${key}: "${phrase}"`);
    }
  }
  assert.deepEqual(lost, [], "trigger phrases missing from their descriptions");
});

// Built-in CLI commands (/compact, /context, …) are not skills and the model cannot run them,
// so an always-read instruction to run one is dead text.
test("no always-read file instructs a built-in slash command", () => {
  const builtins = /(^|[\s(`'"])\/(compact|context|rewind|usage|memory|todos|tasks|subtask|plan|clear)\b/m;
  const files = ["output-styles/discipline.md", "doer-rules.md", "skills/routing/SKILL.md"];
  const hits = files.filter((f) => builtins.test(read(f)));
  assert.deepEqual(hits, [], "always-read files naming a built-in command");
});

// Always-read files: loaded whole by every session (the style), every coordinator turn (routing's references) or every
// doer (doer-rules, the house rules every brief carries). Held at measured size; `target` is the DISC-351 target shape.
export const BUDGETS = [
  { file: "output-styles/discipline.md", words: 800, target: 800 },
  // HARD-RULES 6098 -> 6152 (DISC-418, operator 2026-11-29): 26(d) now sweeps every thread state in every project (+54 words measured with bodyWords); the old hourly-idle-check wording is kept, not offset.
  // HARD-RULES 6152 -> 6205 (2026-11-29 vault-PR review rule; +25 first, +28 in review round 1 for the wider path list, the Mac-job PR sentence and the claim/done-commit clause; measured with bodyWords): rule 6 holds the one statement of which vault PRs need a reviewer (replaces the notes-only parenthetical, no new rule) and rule 25's asks sentence says no-visible-effect calls are never a card; the restatements in quality, BATON, release-deploy, releaseops, reviewer, vault-write and OPERATOR-REPLIES became pointers (OPERATOR-REPLIES 2385 -> 2393, at its ceiling, from the one reworded "choice" row; releaseops -4, reviewer -11 words).
  // HARD-RULES 6205 -> 6333 (1.219.0, rulings 2026-11-30 vault-only merge and Status Boards; measured with bodyWords): rule 6 gains the one no-operator-go sentence for vault-only PRs, and one unnumbered paragraph maps the Status-doc rules onto boards; no numbered rule added (count stays 26). The Status-doc paragraphs are kept because their scripts still bind wherever the vault names a doc.
  // HARD-RULES 6333 -> 6366 (1.220.0, ruling 2026-11-30-automation-threads-resolve-themselves; measured with bodyWords): one clause in 26(d) widens "a finished thread is resolved" to threads a scheduled task starts; no numbered rule added (count stays 26).
  // HARD-RULES 6366 -> 6406 (1.223.0, ruling 2026-12-01-threads-resolve-unless-working-or-waiting; measured with bodyWords): 26(d) says a thread stays open only while working or waiting, the coordinator resolves the rest without asking, and a leftover draft PR holds nothing open; no numbered rule added (count stays 26).
  // HARD-RULES 6406 -> 6544 (1.226.0, ruling 2026-12-01-keep-work-moving-past-blockers, DISC-437; measured with bodyWords): 26(e) makes the checklist the live plan (plan-stop.mjs binds it), blockers fork, his asks reach him with the link, cross-project asks are backlog rows, releases hold no work; no numbered rule added (count stays 26).
  { file: "skills/routing/references/HARD-RULES.md", words: 6544, target: 2500 },
  // OPERATOR-REPLIES 2255 -> 2393: the one "Communication forms" section (DISC-413, operator 2026-11-29) replaces the card, chart and preview lines in HARD-RULES 25, BATON, RELEASE-PATH and present-for-review.
  // OPERATOR-REPLIES 2393 -> 2396 (idea lifecycle follow-up 1.217.1): the Needed-from-you line names the 30-day idea rule (+3 words, measured).
  // OPERATOR-REPLIES 2396 -> 2409 (1.219.0): the Status doc paragraph points at the board rule (+13 words, measured).
  { file: "skills/routing/references/OPERATOR-REPLIES.md", words: 2409, lines: 132, target: 1500 },
  // doer-rules 3885 -> 4005 (DISC-418, operator 2026-11-29): the one "Work from the goal" entry merges the root-cause line with five new points (+120 words, measured with this test's bodyWords); retired: the two-footnotes line, folded into point 5, and the reviewer's restated symptom sentence, now a pointer.
  // doer-rules 4005 -> 4027 (idea lifecycle, operator 2026-11-29): the ideas-are-rows entry now names the idea status and the 30-day offer (+22 words, measured with this test's bodyWords).
  // doer-rules 4027 -> 4062 (goals standard, operator 2026-11-30): point (7) on goals, routes and review (+35 words, measured); the detail lives in routing/references/GOALS.md.
  { file: "doer-rules.md", words: 4062, lines: 334, target: 2500 },
  { file: "skills/dispatch-brief/references/HOUSE-RULES.md", words: 734, target: 400 },
  // Intake step 1: a file with no budget row earns one at measured size. This clause earned its own file this row.
  { file: "skills/skill-authoring/SKILL.md", words: 1011, target: 1011 },
];

for (const { file, words, lines } of BUDGETS) {
  test(`${file} stays within its ${words}-word budget`, () => {
    const text = read(file);
    const count = bodyWords(text);
    assert.ok(count <= words, `${file} is ${count} words; its budget is ${words}. Retire or shorten a rule to make room (skill-authoring § Lesson intake)`);
    if (lines) assert.ok(text.trimEnd().split("\n").length <= lines, `${file} is over its ${lines}-line budget`);
  });
}

// Finding 7 (DISC-351): after a context summary each skill is re-attached with only its first 5,000 tokens,
// so no body may outgrow that. 1,500 words is about 2,000 tokens, leaving room for the frontmatter.
test("no skill body is over 1,500 words", () => {
  const over = readdirSync(join(repo, "skills"))
    .filter((n) => existsSync(join(repo, "skills", n, "SKILL.md")))
    .map((n) => ({ skill: n, words: bodyWords(read(`skills/${n}/SKILL.md`)) }))
    .filter(({ words }) => words > 1500);
  assert.deepEqual(over, [], "skill bodies over 1,500 words");
});

// Thread close-out (1.213.0): a project thread resolves by filing results, updating its Status row and resolving;
// the coordinator's seven-section wrap stays below it, and pause-resume opens with the one-line thread pause.
test("wrap names the thread close-out path ahead of the coordinator's wrap", () => {
  const w = read("skills/wrap/SKILL.md").replace(/\s+/g, " ");
  const at = (s) => w.indexOf(s);
  assert.ok(at("## Thread close-out") > -1 && at("## Thread close-out") < at("## Hard fail"), "close-out comes first");
  assert.ok(at("## Thread close-out") < at("## The coordinator's wrap: seven sections"));
  assert.match(w, /file each result, decision and lesson with `vault-write`; update your row where `coordinator\/status-doc\.md` says; resolve the thread/);
  assert.match(w, /handover only when work continues and no thread owns it/);
  assert.match(w, /Context fill \(70%\) triggers this path too/);
});
test("wrap and pause-resume still fire for their trigger words", () => {
  const d = (n) => /description:\s*>-\s*([\s\S]*?)\n---/.exec(read(`skills/${n}/SKILL.md`))[1].replace(/\s+/g, " ").toLowerCase();
  for (const p of ["wrap up", "close out", "hand over", "ending a coordination session"]) assert.ok(d("wrap").includes(p), p);
  for (const p of ["pause", "resume", "pick up where we left off"]) assert.ok(d("pause-resume").includes(p), p);
  assert.match(read("skills/pause-resume/SKILL.md").replace(/\s+/g, " "), /A thread pauses by saying in one line what it waits on and who owns the next step/);
});
