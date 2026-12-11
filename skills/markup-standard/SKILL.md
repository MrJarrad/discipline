---
name: markup-standard
description: >-
  Use when writing or reviewing HTML or JSX that ships to a browser, before
  marking UI work done, or to check whether UI is accessible (WCAG audit:
  contrast, keyboard, focus, touch targets): landmarks, headings, link vs
  button, alt text, Tailwind classes, meta. Experience review is design-review.
---

# Markup Standard

Shipped HTML is a contract with browsers, assistive technology, and search crawlers —
not just a rendering target for CSS. This skill is that contract's definition of done.
It sits alongside `design-craft` (which governs *tokens and visual composition*): this
skill governs *element choice and document structure*, the layer beneath the pixels.

Every rule below is grounded in either the [2026-07-27 markup audit](#source) of
jarrad.design's served HTML, or a cited standard (WHATWG HTML, WAI-ARIA APG, WCAG).
None of it is invented preference.

<a id="source"></a>
**Source audit:** `~/JHD/vault/projects/portfolio/audits/2026-07-27-markup-audit.md` — 12 routes, curled
live, parsed for element/landmark/heading/class stats, cross-checked with axe-core.
Findings cited below as **[Audit #N]**.

## Semantic element selection

The element carries the meaning; a `div` with a click handler carries none. Reach for the
element whose name describes the content — `nav`, `main`, `article`, `section`, `aside`,
`figure`, `button`, `a`, `ul`/`ol`, `table` — before reaching for a `div` plus ARIA. ARIA
patches a gap; it never substitutes for an element that already exists.

**Semantics are decided in code, never authored in the design file.** The heading outline
comes from the page's own structure — one `<h1>`, then `<h2>`/`<h3>` by nesting — and the
element from what the content *is*. A design file authors text **styles**; it is never asked
to annotate heading levels or tags per instance, and a `semantic(<tag>)` hint arriving in an
export is **guidance, not a spec** — following it is not required and departing from it is
not a deviation (operator ruling 2026-09-16: per-instance heading annotation is "a huge
amount of design tech debt").

**One implementation per component:** `design-system` owns the rule; a second file re-rendering the same design is a defect.

The full element-by-element table, the Tailwind class-discipline rules, and the **Exceed
tier** (what "beyond this skill's own floor" means and when it applies) are in
[ELEMENTS-AND-CLASSES.md](references/ELEMENTS-AND-CLASSES.md).

## Landmark & outline rules

**Landmarks — one instance, or a distinguishing label.**
Per WAI-ARIA APG's [Landmark Regions](https://www.w3.org/WAI/ARIA/apg/practices/landmark-regions/):
`banner`/`header` and `contentinfo`/`footer` are limited to one per page; `main` should
appear exactly once; `nav` may appear more than once but **"when multiple landmarks of
the same type appear on a page, each should have a unique label"** (exception: identical
link sets, e.g. duplicate pagination, may share a label).

- Every route ships exactly one `<header>`, one `<main>`, and (new requirement) one
  `<footer>` — mount `<footer>` once in the root layout, not per-page. **[Audit #1]**
- When two `<nav>` elements coexist in the DOM (desktop + mobile toggles), each gets
  `aria-label="Primary"` / `aria-label="Mobile"` — even if only one is visible at a
  given viewport, both are in the markup and must be disambiguated. **[Audit #7]**

**Heading outline — never skip a level, exactly one `<h1>` per page.**
Per WHATWG's [heading and outline algorithm](https://html.spec.whatwg.org/multipage/sections.html#headings-and-outlines):
*"Each heading following another heading... must have a heading level that is less
than, equal to, or 1 greater than [the previous heading's] level."* Jumping `h1` → `h3`
is explicitly the spec's own non-conforming example. The spec also treats starting a
document below `h1`, or omitting `h1` entirely, as poor practice for readability and AT
navigation.

- Every route has exactly one `<h1>` naming the page, before any other heading.
  **[Audit #2]** — `/kit` and `/projects/yardsale/v2` currently ship zero.
- No level is skipped between adjacent headings. **[Audit #4]** — `/`, `/projects`,
  `/v2` jump `h1` → `h3` because grid/card sections have no `h2` section label.
- One concept, one heading level, everywhere it appears. If a component renders "this
  page/section's title" in more than one context (page header vs. nested feature
  block), give it an explicit level prop rather than hardcoding a tag — **[Audit #5]**
  documents `HeaderMedia`'s `titleAs?: "h1" | "h2"` prop (`header-media.tsx:15-24`,
  consumed by `pagination-page.tsx:29` specifically to avoid a duplicate `h1`) as the
  already-correct in-codebase pattern; every title-rendering component should carry the
  same prop rather than reinventing the decision per component.

## Link vs. button — the test

Ask **"what happens when this activates?"**

- **The URL changes / the browser navigates (including client-side route change)** →
  `<a href>`. Never wrap a router push in a `<button>` or a `<div onClick>`.
- **Something happens on the current page and the URL does not change** (open a modal,
  toggle a panel, submit a form, change a value) → `<button type="button">`.
- A styled `<a>` and a styled `<button>` are allowed to look identical — that's a CVA
  variant question (`design-craft`'s domain), not a reason to pick the wrong element for
  the convenience of shared styling.

Grounded in WHATWG's [button element](https://html.spec.whatwg.org/multipage/form-elements.html#the-button-element)
(action-triggering, no navigation semantics) vs. [`<a>`](https://html.spec.whatwg.org/multipage/text-level-semantics.html#the-a-element)
(`href` "affect[s] what happens when users follow hyperlinks" — resource navigation).

## Alt text policy

Per WHATWG's [alt attribute requirements](https://html.spec.whatwg.org/multipage/images.html#alt):

1. **Every content-bearing `<img>` gets a non-empty, non-redundant `alt`.** Already
   enforced sitewide via `Media`'s required prop (`media.tsx:305-307`) — **[Audit #14]**,
   keep this gate, don't add an escape hatch (`alt=""` as a default, optional prop).
2. **Purely decorative images get `alt=""`**, never a filename or omitted attribute —
   this removes them from the AT tree instead of announcing noise.
3. **Never duplicate adjacent visible text.** If a caption/label right next to the image
   already states what the image shows, the image's alt is redundant and should be
   `alt=""`. **[Audit #10]** — `/projects/yardsale/v2`'s teaser image has
   `alt="Oliver Cabell"` sitting directly next to visible text reading "Oliver Cabell";
   axe-core's `image-redundant-alt` flags exactly this pattern.

## Head/meta hygiene

**[Audit #9]** — every route shared one static description and shipped no Open Graph,
Twitter Card, canonical or structured data. Every route: its own `<title>` and
description, `openGraph` + `twitter` fields, one `canonical`, a JSON-LD `Person`/`WebSite`
block in the root layout, and `robots: noindex` on prototype routes reachable at a real
URL (**[Audit #11]**). Page-level content rules: next section.

## Meta content (SEO and share surfaces)

Every web build is checked for these — part of done. Wording is `brand-voice`'s
(`references/METADATA.md`); this skill checks presence, uniqueness and consistency.

- **Title**: one per route, unique, one site-wide pattern, about 60 characters max.
- **Description**: one per route, unique, from real page content; length per `brand-voice` METADATA.
- **Alt text**: [Alt text policy](#alt-text-policy).
- **Favicon/icon set**: tab, Apple touch and manifest icons all resolve.
- **Share image**: 1200×630 `og:image` with alt on every shareable route.
- **Noindex pages** stay out of the sitemap.

Checklist and worked example: [META-CONTENT.md](references/META-CONTENT.md); check with
VERIFICATION.md § Markup pass, step 5.

## Class discipline (Tailwind)

Utilities express the design system's tokens, never raw values: no arbitrary `[13px]`-style
values where a token exists, no duplicated utility strings that should be a component, and
no class soup standing in for a named part. Rules in full:
[ELEMENTS-AND-CLASSES.md](references/ELEMENTS-AND-CLASSES.md).

## Verification recipe

Served markup is the artefact under test — not the JSX, not a screenshot. Two passes, both cited
as evidence: the **markup pass** (outline, landmarks, class discipline, head, meta content) and the
**accessibility pass**, this skill's WCAG 2.2 AA audit. The accessibility pass runs on every route a
UI change touches and is the whole audit when one is asked for: `hooks/scripts/a11y-check.mjs`
measures contrast, keyboard reach, focus shown and not hidden, reflow, target size and reduced
motion, and a by-hand table covers what a script cannot decide. Evidence is a row per criterion,
never "looks accessible". The recipe is [VERIFICATION.md](references/VERIFICATION.md).
