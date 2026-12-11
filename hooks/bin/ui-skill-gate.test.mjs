// DISC-470: a thread's first edit to UI or motion code is held once until the skill for that work is loaded.
// Run: node --test hooks/bin/ui-skill-gate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { bashTargets, decide, loaded, needed, writes } from "./ui-skill-gate.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const gate = join(here, "ui-skill-gate.mjs");
const dir = mkdtempSync(join(tmpdir(), "usg-"));
const skillLine = (skill) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t", name: "Skill", input: { skill } }] } });
const transcript = (...skills) => { const p = join(dir, `t-${Math.random()}.jsonl`); writeFileSync(p, skills.map(skillLine).join("\n") + "\n"); return p; };
const run = (input, home = mkdtempSync(join(dir, "h-"))) => {
  const out = execFileSync(process.execPath, [gate], { input: JSON.stringify({ session_id: "s1", ...input }), encoding: "utf8", env: { ...process.env, HOME: home } });
  return out.trim() ? JSON.parse(out).hookSpecificOutput : { permissionDecision: "allow" };
};
const edit = (file_path, new_string = "x") => ({ tool_name: "Edit", tool_input: { file_path, old_string: "a", new_string } });

test("the work each write calls for", () => {
  const n = (tool, input) => needed(writes(tool, input));
  assert.deepEqual(n("Edit", { file_path: "/home/user/wt/a/src/components/overlay-project-read-view.tsx", new_string: "x" }), ["design-craft", "markup-standard"]);
  assert.deepEqual(n("Write", { file_path: "src/styles/site.css", content: "a { color: var(--ink) }" }), ["design-craft"]);
  assert.deepEqual(n("Write", { file_path: "src/styles/site.css", content: "a { transition: opacity var(--dur-2) }" }), ["design-craft", "motion"]);
  assert.deepEqual(n("Write", { file_path: "rebuild/motion/rise.ts", content: "export const x = 1" }), ["motion"], "a motion-named path");
  assert.deepEqual(n("Edit", { file_path: "rebuild/glimpse.ts", new_string: "requestAnimationFrame(step)" }), ["motion"], "motion in what it writes");
  assert.deepEqual(n("Edit", { file_path: "src/lib/hover.ts", new_string: 'el.style.transition = "opacity 200ms"' }), ["design-craft", "motion"], "an element's style is UI too");
  assert.deepEqual(n("MultiEdit", { file_path: "src/lib/a.ts", edits: [{ new_string: "x" }, { new_string: "gsap.to(el, {})" }] }), ["motion"]);
  assert.deepEqual(n("Edit", { file_path: "src/lib/fetch-feed.ts", new_string: "RETRIES = 5" }), [], "plain logic");
  const band = join(dir, "hover-band.ts");
  writeFileSync(band, "export const BAND = 0.4;\nexport const inBand = (r: DOMRect) => Math.abs(r.top - window.innerHeight / 2) < 10;\n");
  assert.deepEqual(n("Edit", { file_path: band.replace(/^\/tmp\//, "/x/"), new_string: "BAND = 0.5" }), [], "a path that cannot be read is judged by the edit alone");
  const liveDir = mkdtempSync(join(here, ".usg-")); /* not under /tmp, which the gate skips */
  const live = join(liveDir, "hover-band.ts");
  writeFileSync(live, readFileSync(band, "utf8"));
  assert.deepEqual(n("Edit", { file_path: live, new_string: "BAND = 0.5" }), ["design-craft"], "a one-line edit to a file that drives what a user sees");
  rmSync(liveDir, { recursive: true, force: true });
  assert.deepEqual(n("Write", { file_path: "src/lib/tile.ts", content: "tile.classList.add('is-hover')" }), ["design-craft"]);
  for (const p of ["src/a.test.tsx", "src/a.spec.ts", "types/a.d.ts", "node_modules/x/a.tsx", "/tmp/probe.html", "tests/a.tsx", "README.md", "skills/motion/SKILL.md"])
    assert.deepEqual(n("Write", { file_path: p, content: "@keyframes a {}" }), [], p);
});

test("a shell command counts only for the files it writes", () => {
  assert.deepEqual(bashTargets("grep -n foo src/a.tsx 2>/dev/null | head > /tmp/x.txt"), ["/tmp/x.txt"]);
  assert.deepEqual(needed(writes("Bash", { command: "grep -n foo src/a.tsx 2>/dev/null | head > /tmp/x.txt" })), [], "a read of a UI file");
  assert.deepEqual(needed(writes("Bash", { command: "git diff src/a.tsx && cat src/a.css" })), []);
  assert.deepEqual(needed(writes("Bash", { command: "cp src/a.tsx /tmp/a.tsx" })), [], "a copy out");
  assert.deepEqual(needed(writes("Bash", { command: "sed -i 's/a/b/' src/components/x.tsx" })), ["design-craft", "markup-standard"]);
  assert.deepEqual(needed(writes("Bash", { command: "cat > rebuild/motion/rise.ts <<'EOF'\nx\nEOF" })), ["motion"]);
  assert.deepEqual(needed(writes("Bash", { command: "echo x | tee src/site.css" })), ["design-craft"]);
  assert.deepEqual(needed(writes("Bash", { command: "python3 - <<'EOF'\nopen('src/a.scss','w').write('x')\nEOF" })), ["design-craft"]);
});

test("round 1 review: motion forms, Bash write forms, quoted text, skipped folders", () => {
  const w = (file_path, content) => needed(writes("Write", { file_path, content }));
  const b = (command) => needed(writes("Bash", { command }));
  assert.deepEqual(w("src/a.ts", 'el.animate(frames, { duration: 300, easing: "ease-out" })'), ["motion"]);
  assert.deepEqual(w("src/a.ts", "document.startViewTransition(() => swap())"), ["motion"]);
  assert.deepEqual(w("src/a.ts", "y = lerp(y, target, 0.1)"), ["motion"]);
  assert.deepEqual(w("src/a.tsx", '<div className="transition-opacity duration-200 ease-out" />'), ["design-craft", "markup-standard", "motion"]);
  assert.deepEqual(w("src/a.tsx", "<motion.div animate={{ x: 4 }} />"), ["design-craft", "markup-standard", "motion"]);
  assert.deepEqual(w("src/a.ts", "// the state transition is here"), [], "a word in prose is not motion");
  for (const c of ["sed -E -i s/a/b/ src/a.tsx", "sed -e s/a/b/ -i src/a.tsx", "cat src/a.tsx | cp /dev/stdin src/b.tsx", "npx prettier --write src/a.tsx", "git mv src/a.tsx src/b.tsx"])
    assert.deepEqual(b(c), ["design-craft", "markup-standard"], c);
  assert.deepEqual(b("perl -0pi -e s/a/b/ src/a.css"), ["design-craft"]);
  assert.deepEqual(b(`python3 -c "open('src/a.css','w').write('x')"`), ["design-craft"]);
  for (const c of ['gh api repos/x/y/issues/1/comments -f body="see > src/b.tsx"', `node -e "const s=require('fs').readFileSync('src/a.tsx','utf8'); require('fs').writeFileSync('out.json', s)"`, "sed -n 1,5p src/a.tsx", "cat e2e/a.tsx > e2e/b.tsx", "git apply --stat x.patch"])
    assert.deepEqual(b(c), [], c);
  for (const p of ["/private/tmp/a.tsx", "meta/skill-eval/fixtures/site/src/a.tsx", "e2e/flow.tsx"]) assert.deepEqual(w(p, "x"), [], p);
});

test("round 2 follow-ups: hand-rolled tweens count as motion; option bags, folder names and emails do not", () => {
  const w = (file_path, content) => needed(writes("Write", { file_path, content }));
  assert.deepEqual(w("rebuild/rise.ts", "panel.style.transform = `translateY(${(1 - p) * 24}px)`;\npanel.style.opacity = String(p);"), ["design-craft", "motion"], "the fixture's own per-frame tween");
  assert.deepEqual(w("src/a.ts", "words.forEach((el, i) => setTimeout(() => el.classList.add('in'), i * 40))"), ["design-craft", "motion"], "a setTimeout stagger");
  assert.deepEqual(w("src/a.css", ".tile:hover { transform: translateY(-4px) }"), ["design-craft", "motion"]);
  assert.deepEqual(w("src/a.ts", "el.animate(frames, { duration: 300, fill: 'forwards' })"), ["motion"]);
  assert.deepEqual(w("src/queue.ts", "queue.add(job, { duration: 5000, attempts: 3 })"), [], "a duration in a queue option");
  for (const f of ["src/lib/feed.ts", "src/feed.ts", "hooks/gate.mjs", "index.ts"])
    assert.deepEqual(w(`/home/user/wt/motion-fix-abc/${f}`, "RETRIES = 5"), [], `a worktree named for motion: ${f}`);
  assert.deepEqual(w("/Users/j/JHD/motion-lab/main/src/feed.ts", "x = 1"), [], "a Mac clone named for motion");
  assert.deepEqual(w("/home/user/wt/x/rebuild/motion/rise.ts", "x"), ["motion"], "a motion folder holding the file still counts");
  assert.deepEqual(w("src/components/email/SignupForm.tsx", "<form />"), ["design-craft", "markup-standard"], "a UI folder named email is still UI");
  assert.deepEqual(w("/home/user/wt/x/src/motion/hooks/useRise.ts", "export const x = 1"), ["motion"], "a motion folder two levels up");
  assert.deepEqual(w("src/a.ts", "anime({ targets: el, duration: 800 })"), ["motion"]);
  assert.deepEqual(w("src/a.ts", "el.animate(f, { delay: 40, duration: 300 })"), ["motion"]);
  const t0 = Date.now(); w("src/a.ts", "{".repeat(20000) + "duration:"); assert.ok(Date.now() - t0 < 5000, "bounded scan");
});

test("loaded: a Skill call in any field order, and a slash command", () => {
  const got = loaded(JSON.stringify({ message: { content: [{ type: "tool_use", name: "Skill", input: { args: "x", skill: "discipline:motion" } }] } }) + "\n<command-name>/discipline:design-craft</command-name>");
  assert.deepEqual([...got].sort(), ["design-craft", "motion"]);
});

test("a subagent is asked for itself, from its own transcript when the hook is given one", () => {
  const input = { session_id: "s", ...edit("src/components/a.tsx") };
  const parent = decide(input, { transcript: "" });
  assert.ok(parent.deny);
  assert.ok(decide({ ...input, agent_id: "a1" }, { transcript: "", state: parent.state }).deny, "a builder subagent is still asked");
  const home = mkdtempSync(join(dir, "h-"));
  const r = run({ ...edit("src/components/a.tsx"), agent_id: "a2", transcript_path: transcript(), agent_transcript_path: transcript("design-craft", "markup-standard") }, home);
  assert.equal(r.permissionDecision, "allow", "its own loads count");
});

test("decide: held once a thread for the skills not yet loaded", () => {
  const input = { session_id: "s", ...edit("src/components/a.tsx") };
  const first = decide(input, { transcript: skillLine("discipline:design-craft"), now: 1 });
  assert.match(first.deny, /`markup-standard` is not loaded/);
  assert.doesNotMatch(first.deny, /design-craft/);
  const second = decide(input, { transcript: "", state: first.state, now: 2 });
  assert.equal(second.deny, null, "the same skill is never asked for twice");
  assert.equal(decide({ ...input, session_id: "other" }, { transcript: "", state: first.state }).deny !== null, true, "another thread is asked");
  assert.equal(decide(input, { transcript: [skillLine("design-craft"), skillLine("markup-standard")].join("\n") }).deny, null);
});

test("the hook: held, then the same call goes through; a loaded skill is never held", () => {
  const home = mkdtempSync(join(dir, "h-"));
  const t = transcript("routing");
  const r = run({ ...edit("/home/user/wt/a/rebuild/motion/rise.ts"), transcript_path: t }, home);
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /^ui-skill-gate: \/home\/user\/wt\/a\/rebuild\/motion\/rise\.ts is motion work, and `motion` is not loaded/);
  assert.match(r.permissionDecisionReason, /make the same call again/);
  assert.equal(run({ ...edit("/home/user/wt/a/rebuild/motion/rise.ts"), transcript_path: t }, home).permissionDecision, "allow");
  assert.equal(run({ ...edit("src/components/a.tsx"), transcript_path: transcript("discipline:design-craft", "markup-standard") }).permissionDecision, "allow");
});

test("fails open: no transcript, no session, unwritable state, bad input, plain work", () => {
  assert.equal(run({ ...edit("src/components/a.tsx"), transcript_path: join(dir, "missing.jsonl") }).permissionDecision, "allow");
  assert.equal(run({ ...edit("src/components/a.tsx"), transcript_path: transcript(), session_id: "" }).permissionDecision, "allow");
  assert.equal(run({ ...edit("src/components/a.tsx"), transcript_path: transcript() }, "/dev/null").permissionDecision, "allow");
  assert.equal(run({ ...edit("src/lib/feed.ts"), transcript_path: transcript() }).permissionDecision, "allow");
  assert.equal(execFileSync(process.execPath, [gate], { input: "nope", encoding: "utf8" }).trim(), "");
});

test("hooks.json runs the gate on edits and shell commands", () => {
  const hooks = JSON.parse(readFileSync(join(here, "..", "hooks.json"), "utf8")).hooks.PreToolUse;
  const h = hooks.find((x) => x.hooks.some((c) => c.command.includes("ui-skill-gate.mjs")));
  assert.ok(h);
  for (const tool of ["Write", "Edit", "MultiEdit", "Bash"]) assert.match(tool, new RegExp(`^(${h.matcher})$`));
});
