# markup-standard — the verification recipe

How served markup and its accessibility are checked, step by step. SKILL.md names the gate; this is the recipe.
Served markup is the artefact under test: `curl` or drive the live dev server or a build preview at the exact
URL, never the `.tsx` alone, because JSX intent and the rendered DOM diverge (conditional landmarks, composed
slots, streaming markers). Every step resolves to a count, a boolean or a list; attach that output as
evidence, per `quality`'s "verify before claiming."

## Markup pass

1. **Outline.** Walk `<h1>`–`<h6>` in document order: exactly one `<h1>`, no level skipped, heading text
   matches the page's real title and section labels.
2. **Landmarks.** Count `<header>`, `<nav>`, `<main>`, `<footer>`: `header` ≤ 1, `main` == 1, `footer` == 1,
   every `<nav>` beyond the first carries a distinct `aria-label`.
3. **Class discipline** on every touched component: a Tailwind stack repeated verbatim across two or more
   call sites in the diff moves to `@layer components` in this change; a visual recipe declared more than
   once in inline `style` or CSS becomes one named class.
4. **Head** on the touched route: title, description, OG/Twitter, canonical and JSON-LD present, and
   route-specific when the route has its own identity.
5. **Meta-content pass** — for every route (sitemap plus any noindex route), assert from the served HTML:
   `<title>` present, unique, one pattern, about 60 characters at most; `meta description` present and
   unique; one canonical; `og:image` and `twitter:image` return 200 as a 1200×630 image; every icon `<link>`
   and the manifest resolve; every `<img>` carries `alt`; noindex routes are absent from the sitemap. Output
   is a per-route table; a blank cell is a finding. Wording quality is `brand-voice`'s read.

## Accessibility pass (WCAG 2.2 AA)

This pass is the accessibility audit: run it on every route a UI change touches, and whole-site when asked
for an audit. It has a measured half and a by-hand half; both go in the evidence.

**Measured.** `node hooks/scripts/a11y-check.mjs <url> [--widths 320,1440]` (from the plugin root). It runs
axe-core on the WCAG 2.0, 2.1 and 2.2 A and AA rules (contrast 1.4.3, alt text 1.1.1, names, roles and values
4.1.2, target size 2.5.8 and the rest axe decides), checks reflow at 320px (1.4.10), walks the page with Tab
(every visible control reached 2.1.1, no trap 2.1.2, focus shown at every stop 2.4.7, no stop hidden whole
under a sticky bar or overlay 2.4.11), and checks two house rules: controls at least 44px at a phone width,
nothing still animating under reduced motion. Exit 0 is clean; exit 1 lists each finding by its criterion;
every `unmeasured` line (text over an image or gradient) gets a by-hand contrast read.

**Focus style.** The indicator every stop shows is the design system's one `focus-visible` pattern
(`design-craft` references/jhd-web/components.md § One focus-visible pattern), visible in forced-colours mode
(`design-craft` TECHNICAL-DESIGN Law 2). An element built outside the house parts carries the same pattern,
never the browser default.

The Tab walk reads the focused element from the browser's accessibility tree, so focus inside custom
elements, frames and a date field's parts is followed exactly; a frame the browser will not let the page
read is listed as unmeasured. A criterion the run could not measure (reflow with no width under
400px, a walk that did not come back round, a page that navigated while focus moved) reads
`unmeasured`, never `pass`.

**By hand,** for what a script cannot decide; each item is checked on the touched surface or written
"not present":

| Criterion | Check |
|---|---|
| 1.4.1 Use of colour | Colour is never the only sign of a state, a link or an error |
| 1.4.11 Non-text contrast | Control borders, icons that carry meaning, and the focus indicator are 3:1 against what is next to them |
| 1.4.4 / 1.4.12 Resize and spacing | At 200% zoom, and with WCAG text spacing applied, nothing is clipped or overlaps |
| 1.4.13 Content on hover or focus | A tooltip or popover can be dismissed with Escape, hovered without vanishing, and stays until dismissed |
| 2.5.3 Label in name | A control's accessible name starts with, or contains, its visible label |
| 2.4.3 Focus order | The Tab order the check printed follows the reading order; a dialog moves focus in, holds it, and returns it on close |
| 2.5.7 Dragging | Every drag (a slider, a carousel, a hoverboard) also works with single clicks or keys |
| 2.2.2 Pause, stop, hide | Motion or video that plays over 5 seconds on its own can be paused |
| 1.2.x Media | Video with speech has captions; audio-only has a transcript |
| 3.3.1, 3.3.2, 3.3.8 Forms | Every input has a visible label; an error names the field and the fix in text; sign-in needs no memory test |
| 4.1.2 by ear | Each control in the touched flow has the right name, role and state: in a cloud thread read Playwright's `locator("body").ariaSnapshot()`; on the Mac, one VoiceOver pass |
| The rest of AA | 1.3.4 orientation, 1.3.5 input purpose, 1.2.5 audio description, 2.5.1/2.5.2 pointer gestures and cancellation, 3.3.7 redundant entry, 3.2.x consistency: each checked where the surface has it |

**Evidence.** Per route, the findings first, ranked by severity: Level A failures (they shut someone out),
then AA, then house rules, and within each the one met earliest in the main task first. Each finding row
names its criterion, where it is, what a user meets, and the fix or its backlog row. Then every other
criterion, grouped by principle (perceivable, operable, understandable, robust): pass, unmeasured with
its by-hand result, or not present. "Looks accessible" is never a row.

## Exceed tier

Run when the brief names the Exceed tier ([ELEMENTS-AND-CLASSES.md](ELEMENTS-AND-CLASSES.md) § Exceed tier).

- **Validator-zero** — `vnu-jar` (or the scoped `html-validate` fallback) on every route's served HTML:
  zero errors and warnings.
- **APCA pass** — `apca-w3` plus a Playwright enumeration on every route: every text and background pair
  clears Lc75 body and Lc60 large, or the gap is on the operator-visible list.
- **No-JS pass** — `curl` plus a Playwright `javaScriptEnabled: false` context on every route: nav works,
  all text is present, every video has a `poster`.
