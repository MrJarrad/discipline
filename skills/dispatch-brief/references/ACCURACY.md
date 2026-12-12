# Accuracy in the brief — one contract unit per job, pixel proof after the yes

Operator ruling 2026-09-20, `accuracy-before-the-link`: *"We need to fix the discipline. So we
aren't in this situation. How do we build more accurately to begin with. You also used open on
this task and outcome was sloppy."* The model is not the lever — brief shape and coverage are.

## One contract unit per build or design job, always

**A build or design brief covering more than one contract unit is malformed at any model, at any effort tier.**
A contract unit is one export `COMPONENT_SET`, one captured page, one component, one motion
source. A whole-surface brief is not an `opus` job; it is a slicing failure. The thread slices
and dispatches one job per unit, each with its own ids, its own lock rows and its own coverage
ledger (`quality` § The coverage ledger).

**The layout-example pair travels with the job as context, not as a second unit.** Examples
of the job's component live in their own export pair; the brief names it beside the
component's export so the doer can derive the page × state × device composition table before
building. Naming it is not widening the job — omitting it, when one exists, is a malformed
brief.

- **DO:** one job per `COMPONENT_SET` — `#4719:258951 NavigationFooter`, nodes listed, its
  example pair named as context.
- **DON'T:** *"rebuild the nav and footer site-wide"* — one job, two component sets, no ledger
  that can be counted.

Escalating the model instead of slicing is the failure this rule names: the nav rebuild ran on
the strongest model available and still collapsed per-device and per-page export values into
single literals, because nothing in the brief made the uncovered nodes visible.

## A banked ruling applies only to what it names

Applying a ruling to a new element is a look call: it goes to the operator as a decision with a recommendation, never to a doer as an instruction ("underline and icon stroke match" was stretched to a deliberately thicker strikethrough).

## Driven rows for interactive UI

An interactive-UI job's done-when names **one driven row per control type it ships** — real mouse
and keyboard input against the running build, asserting open/pick/apply (`quality` references/COVERAGE-LEDGER.md § The
eight row classes). Screenshots and pixel diffs prove look, not function
(`ui-controls-never-clicked-2026-10-05`).

## Pixel proof at the operator's framing

**Measure what he sees, not one property:** a done-when for pinned, hidden or shown names position AND visibility (opacity, display, clip); a header at y = 0 had faded to opacity 0 and passed as pinned.

A built region's after-yes proof is a **headed screenshot at the operator's viewport and at each
breakpoint family, with a pixel assertion on that region**. The screenshot is the operator's whole window, header included, never a crop of the edge or detail in question; the thread opens one before relaying "checked" (a pinned-grid round passed on 200px edge crops while the full window showed a 40%-of-screen white block). A `getComputedStyle` read proves a
declaration exists, not that anything painted — a footer that never painted passed
computed-style checks three rounds running. Inside a blend, filter or clip group, sample painted pixels at the operator's crop; computed style alone passed a slate box in s73.

This proof runs after the operator's yes and never gates the link (`doer-rules.md` § Fixed evidence return).

Figma-contract reviewer: a thread or subagent with the Figma tools only; check its tool list first. A reviewer without them has no Figma tools and no ToolSearch, returns "contract unverified", and the pass is redone (s75, pf #580: two rounds).

## Read-back and verification

- **The read-back states which object a dimension sizes** — a bare number ("48 or 64px wide") is read back against the thing it measures (board, canvas, instance) before dispatch.

- **The brief restates the visible behaviour as a pixel check, not just the mechanism**, and states any thread trade against the look in the read-back, before the build (`hoverboard-loader-curve-lessons-2026-09-28` items 3–4).

- **Verification inside a job is one deterministic repro plus three reps**; a heavier sweep is its own job.
