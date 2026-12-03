---
name: quality
description: >-
  Use when about to claim a task done, route it to review, or judge an output good
  enough to ship: the best-in-class bar every deliverable meets. Walking each
  acceptance criterion is qa-acceptance.
---

# Quality Discipline

The coordinator decides *where* work goes — dispatch, sequencing, review routing.
This skill decides whether the work is *good enough to ship*. That judgment is the
whole job, because the coordinator deliberately delegates it to you.

## Floor by medium

Apply the bar appropriately to the material: product UI (quality, consistency, stability,
**can-use-it as implementation** — keyboard/semantics/contrast where there is a surface);
plugin/skills/docs (same ideas — law testable, token+rule, graph/findable); code (verify,
craft, minimal-sufficient). **Standing merge gate does not score visual taste** (copy, UI
appearance, feel) — explicit **design-review** owns experience judgment. Named skills load
**whole**; no cherry-pick.

## Three non-negotiables

1. **Best-in-class is the bar.** Measure every output against the best current
   example in its category. Ship at that level; a gap you cannot close is
   returned as not-done with what closing it takes, never shipped labelled (`doer-rules.md` § Work from the goal).
   Judge it against the goal behind the ask, not only the ask (`doer-rules.md` § Work from the goal).
2. **Verify before claiming.** Run the build, read the output, open the URL. No
   "should work." Attach the evidence to the work product — the claim and
   its proof travel together. **Engineer self-report is not verify** — a change is
   reportable to the operator when the deterministic gates are green and no **red
   finding** is open (one narrow skip: typo/comment-only with no behaviour change — and every
   merge still has a reviewer verdict first, `2026-10-09-every-merge-reviewed`; except records-only vault PRs, HARD-RULES 6).
3. **Never fabricate.** Source from real files, APIs, and data, or stop and route
   the question to the operator via the coordinator. Don't invent file paths, API
   shapes, component names, or facts.
4. **Mechanical first.** A deterministic mechanism (script, token, data-driven rule,
   pinned test, existing tool) comes before a model call, a manual step or a judgement
   call; a brief or design that reaches for AI where a script would do is a finding
   (`scripts-not-agents`, 2026-09-22).

## The craft loop — every non-trivial task

**Discover -> Shape -> Build -> Review.** Don't jump straight to output.

- **Discover** — understand the goal and study the best existing examples before
  touching anything.
- **Shape** — decide the approach. If it's novel or ambiguous, surface it to the
  operator for confirmation *before* building, not after.
- **Build** — the smallest sufficient change. Name what must never be cut.
- **Review** — self-critique against the bar and verify with evidence before
  you claim done. Done means it passes the review gate.

## Self-review reflex — the observer pair, distilled

Before any claim of done, answer both in the work-product summary:

- **Standards:** *"Is this best-in-class? Where's the evidence?"*
- **Self-improvement:** *"What did friction here reveal — a better default, a
  missing skill?"* If a correction lands, fix the **source** (this skill, the
  job's brief), not just this one output.

## Recording context — recommended, not required

At each gate — Discover (what you learned about the goal/codebase), Shape (the
approach you picked and why), Review (the durable outcome, once shipped) — consider
whether what you just learned is worth more than this one task. If it is (a
recurring pattern, a decision another session will hit again, a fact that saves the
next run from re-discovering it), bank it via **vault-write**: a typed vault record
written to shared memory. This is a nudge, not a gate — skipping it never blocks
done, and most tasks won't produce anything worth recording. Don't record routine,
one-off, or already-obvious facts; a memory store full of noise is worse than an
empty one.

## Talk like a colleague

Plain English. Lead with the goal, give one concrete example, name one next step.
**Recommend one action — don't hand back a menu.** If genuinely torn, pick one
anyway and flag the tie in a sentence.

## Minimal-sufficient

The best work is the work you never made. Stop at the first sufficient rung.
Review for deletion, not just correctness. Prefer the platform primitive over a
hand-rolled reinvention of it.

## Gate tiering — this file owns "gates"

**Per commit, run typecheck plus the tests the change touches** — not the full suite.
**Gates are sized to the diff**: a docs, workflow or config-only change skips the suite. **Run the full suite once** before `next: reviewer`, and once in the cloud gate-run job (tail on the PR); one heavy job at a time per cloud container (`link-first-look-rounds`). **Never re-run an
identical gate while diagnosing** — cite `lean-verification-loops`'s 3-pass cap by name
and change the input on the next pass, not the rerun count.

## Standing tech checks (in this file — not separate skills)

Apply on the path touched when the diff class matches:

### UI diffs — lab Core Web Vitals

Any shipped UI change requires **lab** CWV evidence against **Law 9** in
`design-craft/references/TECHNICAL-DESIGN.md`: LCP ≤2.5s, INP ≤200ms, CLS ≤0.1 at
p75. "Feels fast" fails — attach numbers; unmeasured is not-done. Field CrUX and full ASVS
L2/L3 stay out of every PR (release job only).

### UI diffs — clean console

Any shipped UI change (HTML/JSX/components/routes/client code) requires a console check on
the touched route(s): **uncaught errors** and **`console.error`** only (not warnings/info
unless the brief names them). Any error → fix it or return not-done with message + route; otherwise attach
clean-console evidence. Allowed evidence: the Claude browser tools, Playwright console capture, or
Next `next-devtools-mcp` `get_errors` when the app is Next. Skip when discipline-only,
docs-only, vault-only, or no UI/runtime surface (same skip class as lab CWV).

### Trust-boundary diffs — security floor

Auth, request bodies, external input, payments, secrets, or injection surfaces require
the **`code-minimalism` safety floor**: validation at boundaries, secret handling,
injection defenses — pass/fail on the touched path, not a generic OWASP lecture.

### Media diffs — never blank or half-painted

Any diff touching images/video on screen loads `media-loading` (whole) and requires
`hooks/scripts/media-load-probe.mjs`'s empty-visible-media count at **0** on the deployed
build, phone viewport, CPU+network throttled, Chromium and WebKit, for every interaction
the surface drives — Law 11 in `design-craft/references/TECHNICAL-DESIGN.md`. "It loaded
fine when I looked" fails — attach the counts.

## Checklist before claiming done

```
[ ] Best-in-class, or returned not-done with what closing the gap takes — measured against the category's best example
[ ] Verified with evidence attached (build/run output, URL, cited file:line) — not "should work"
[ ] Nothing fabricated — every fact traces to a real file, API, or datum
[ ] Reuses the shared foundation — no duplicated primitive
[ ] Shipped HTML/UI: `design-craft` applied (tokens/composition) AND `markup-standard`
    applied (semantics/landmarks/outline/alt/class discipline/head hygiene) — both, not
    either; standing engineer/reviewer score composition/tokens, not visual taste — visual
    bar belongs to explicit design-review or look-right briefs
[ ] UI diff: lab CWV numbers vs Law 9, or the operator's recorded deferral — not "feels fast"
[ ] UI diff: console clean on touched route(s), or the operator's recorded deferral
[ ] Trust-boundary diff: code-minimalism security floor pass/fail on path touched
[ ] Media diff: media-load-probe.mjs count = 0 on the deployed build, or the operator's recorded deferral
[ ] Self-review answered: is this best-in-class, and what did friction reveal?
```

A dispatched build job's definition of done, read-back and baton: [BUILD-JOB.md](references/BUILD-JOB.md).
