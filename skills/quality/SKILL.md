---
name: quality
description: >-
  Use when about to claim a task done, mark an issue done, close an increment,
  route it to review, judge an output good enough to ship, or write a coverage
  ledger: every acceptance criterion verified with evidence, at the best-in-class
  bar. Whether a change may merge is merge-review.
---

# Quality

The coordinator decides *where* work goes. This skill decides whether the work is *done*
and *good enough to ship*: the bar every deliverable meets, and the gate that checks each
acceptance criterion (AC) against it before anything is closed.

Read [references/DOS-AND-DONTS.md](references/DOS-AND-DONTS.md) when applying this skill.

## Floor by medium

Apply the bar to the material: product UI (quality, consistency, stability,
**can-use-it as implementation** — `markup-standard`'s accessibility pass where there is a surface);
plugin/skills/docs (same ideas — law testable, token+rule, graph/findable); code (verify,
craft, minimal-sufficient). **Standing merge gate does not score visual taste** (UI
appearance, feel) — explicit **design-review** owns experience judgment. Named skills load
**whole**; no cherry-pick.

## Three non-negotiables

1. **Best-in-class is the bar.** Measure every output against the best current
   example in its category. Ship at that level; a gap you cannot close is
   returned as not-done with what closing it takes, never shipped labelled.
   Judge it against the goal behind the ask, not only the ask (`doer-rules.md` § Work from the goal).
2. **Verify before claiming.** "Code written" (the diff exists, compiles, looks right) is not
   "verified" (you ran it and observed the behaviour). Run the build, read the output, open the
   URL; "should work", "looks correct" and "the logic is there" are unverified, full stop. Attach the
   evidence to the claim. **A builder's self-report is not verify** — a change is reportable to the
   operator when the deterministic gates are green and no **red finding** is open (one narrow skip:
   typo/comment-only with no behaviour change — and every merge still has a reviewer verdict first,
   `2026-10-09-every-merge-reviewed`; except records-only vault PRs, HARD-RULES 6).
3. **Never fabricate.** Source from real files, APIs, and data, or stop and route
   the question to the operator via the coordinator. Don't invent file paths, API
   shapes, component names, or facts.

## The acceptance gate

The gate between "I made the change" and "close the issue". Evidence uses `verify-finding`'s
typed sources (`[code]`, `[test]`, `[runtime]`).

1. **Enumerate the ACs** straight from the task or brief. No explicit ACs: derive them from the
   issue as written before you started, or flag it under-specified and ask. Never invent lenient
   ones after the fact.
2. **Verify each one** — state it, do the thing that proves it, record the evidence beside it. An
   AC with no evidence is unverified however confident the code feels. **An AC verified by a value
   copied out of the contract into the test is unverified** (`test-first` § Gates assert the
   mechanism). Timing, enumeration, measurement, load A/B, eye-vs-number, sound and served-build
   claims each carry a rule learned on real jobs: read
   [references/EVIDENCE-THAT-HOLDS.md](references/EVIDENCE-THAT-HOLDS.md) before claiming any of them.
3. **Block the close on any unmet or unverified AC.** Name the gap: which AC, what is missing,
   what would prove it. Two honest outcomes: **defer** (the operator's recorded scope deferral,
   never a reviewer's call or a stopgap build) or **block** (do the work, re-run the gate). Never
   round a partial pass up.
4. **Report every AC** — met with evidence, deferred, or blocked with the gap. A report of only the
   passes is a highlight reel, not a gate.

### The coverage ledger

A job above `line` size returns one row per item in its contract,
written **before** the work; a contract item with no row is red, and every ledger carries the
eight row classes (geometry, tokens per mode, copy, links, states, behaviour annotations,
semantics, absence). Interactive UI carries a driven row per control type. Rule, row shape, the
classes and what an item is per contract: [references/COVERAGE-LEDGER.md](references/COVERAGE-LEDGER.md).

### Figma-contracted UI

Parity classes are each evidenced by a matched pair, never one side and a
claim; look is proven by the link: [references/FIGMA-PAIR.md](references/FIGMA-PAIR.md).

## The craft loop — every non-trivial task

**Discover -> Shape -> Build -> Review.** Don't jump straight to output.

- **Discover** — understand the goal and study the best existing examples before
  touching anything.
- **Shape** — decide the approach. If it's novel or ambiguous, surface it to the
  operator for confirmation *before* building, not after.
- **Build** — the smallest sufficient change (`code-minimalism`). Name what must never be cut.
- **Review** — self-critique against the bar and run the acceptance gate before you claim done.

## Self-review reflex

Before any claim of done, answer both in the work-product summary:

- **Standards:** *"Is this best-in-class? Where's the evidence?"*
- **Self-improvement:** *"What did friction here reveal — a better default, a
  missing skill?"* If a correction lands, fix the **source** (this skill, the
  job's brief), not just this one output.

What you learned that outlives the task (a recurring pattern, a decision another thread will
hit) may be banked with **vault-write**; a nudge, never a gate, and never routine facts.

## Talk like a colleague

Plain English. Lead with the goal, give one concrete example, name one next step.
**Recommend one action — don't hand back a menu.** If genuinely torn, pick one
anyway and flag the tie in a sentence.

## Gate tiering — this file owns "gates"

**Per commit, run typecheck plus the tests the change touches** — not the full suite.
**Gates are sized to the diff**: a docs, workflow or config-only change skips the suite. **The full suite runs once per PR, in the cloud gate-run job** (tail on the PR), never inside a job; one heavy job at a time per cloud container (`link-first-look-rounds`). **Never re-run an
identical gate while diagnosing**: three passes at most, and each pass changes the input, not the rerun count.

## Standing tech checks (in this file — not separate skills)

Apply on the path touched when the diff class matches:

### UI diffs — lab Core Web Vitals

Any shipped UI change requires **lab** CWV evidence against **Law 9** in
`design-craft/references/TECHNICAL-DESIGN.md`: LCP ≤2.5s, INP ≤200ms, CLS ≤0.1 at
p75. "Feels fast" fails — attach numbers; unmeasured is not-done. Field CrUX and full ASVS
L2/L3 stay out of every PR (release job only).

### UI diffs — clean console

Any shipped UI change (HTML/JSX/components/routes/client code) requires a console check on
the touched route(s): **uncaught errors** and **`console.error`** only. Any error → fix it or
return not-done with message + route; otherwise attach clean-console evidence (Claude browser
tools, Playwright console capture, or Next `next-devtools-mcp` `get_errors`). Skip when
discipline-only, docs-only, vault-only, or no UI/runtime surface.

### Trust-boundary diffs — the security floor

Auth, request bodies, external input, payments, secrets, or injection surfaces: pass/fail on
the touched path, never cut for brevity at any size class:

- **Input validation at trust boundaries** (auth, request bodies, external data).
- **Error handling that prevents data loss.**
- **Security measures** — authn/authz, secret handling, injection defenses.
- **Tests** for real behaviour; fewer lines of product code never means fewer tests.

### Media diffs — never blank or half-painted

Any diff touching images/video on screen loads `media-loading` (whole) and requires
`hooks/scripts/media-load-probe.mjs`'s empty-visible-media count at **0** on the deployed
build, phone viewport, CPU+network throttled, Chromium and WebKit, for every interaction
the surface drives — Law 11 in `design-craft/references/TECHNICAL-DESIGN.md`. "It loaded
fine when I looked" fails — attach the counts.

## Checklist before claiming done

```
[ ] Best-in-class, or returned not-done with what closing the gap takes
[ ] Every AC listed with evidence beside it: met, deferred (operator's record) or blocked
[ ] Coverage ledger above line size: every contract item a row, all eight classes
[ ] Nothing fabricated — every fact traces to a real file, API, or datum
[ ] Reuses the shared foundation — no duplicated primitive
[ ] Shipped HTML/UI: `design-craft` AND `markup-standard` applied; composition and tokens scored, not visual taste
[ ] UI diff: lab CWV numbers vs Law 9 and a clean console, or the operator's recorded deferral
[ ] Trust-boundary diff: security floor pass/fail on the path touched
[ ] Media diff: media-load-probe.mjs count = 0 on the deployed build, or the operator's recorded deferral
[ ] Self-review answered: is this best-in-class, and what did friction reveal?
```

A dispatched build job's definition of done and baton: [references/BUILD-JOB.md](references/BUILD-JOB.md).
