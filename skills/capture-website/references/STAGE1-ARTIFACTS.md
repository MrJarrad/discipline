# What Stage 1 banks

What Stage 1 banks:

- **Screenshots** — desktop 1440 + mobile 390, every viewport-height scroll position
  (`desktop-NN.png`, `mobile-NN.png`). Record the full mode vector per artifact:
  `viewport: desktop|mobile, theme: light|dark|no-toggle-observed`. If the site exposes
  a theme toggle or respects `prefers-color-scheme`, capture both theme states the same
  way desktop/mobile are both captured — an unrecorded theme axis is a gap, not an
  absence of the axis.
- **Computed tokens** (`tokens.json`) — `getComputedStyle` per representative element:
  tag, text, font, size, weight, tracking, leading, color, bg, radius. Rendered truth,
  not static CSS. Where feasible, also record the *declared* value alongside the
  *computed* one (e.g. via `element.style` / stylesheet lookup for `var(--x)` refs), not
  just `getComputedStyle`'s resolved pixel. A value traceable to a custom property is a
  system value; a literal in the cascade with no var() behind it is the notable finding
  — flag it the same way a raw Figma property is flagged. Serialize in a stable order
  ([RECAPTURE.md](RECAPTURE.md)).
- **Geometry** (`geometry.json`) — bounding rects of key modules. A dozen rects describe
  a grid better than a paragraph. Serialize in a stable order ([RECAPTURE.md](RECAPTURE.md)).
- **Motion** (`scroll.webm` + `motion-samples.json` + `motion-environment.json`) —
  `scroll.webm` is the scroll-through for human eyes and **required tape** when
  `motion-environment.json` reports `tapeRequired: true` (canvas/WebGL). `motion-samples.json`
  holds measured clocks — one row per observed animation: `construction` (`css` | `gsap`),
  `property`, `trigger`, `duration`, `curve`, `stagger`, `target`. Without samples **and**
  tape where required, motion gets invented or reduced to adjectives ("smooth", "snappy").
- **Code** — full rendered `page.html`, all stylesheets in `styles/`, script inventory
  `scripts.json`, and `design-system.json` (custom properties, breakpoints, keyframes,
  easings, font faces). The markup and CSS *are* the design system; the stack is legible
  from asset URLs.
- **Interaction states** (`states.json` + `states/*.png`, `capture-states.mjs`, DISC-516) — on every capture
  with a control, not only when interactivity seems to matter: a page read at rest misses what its controls
  show (Tally's Umami walk, 14 Dec 2026). Per kind of control (select, menu, dialog, disclosure, tabs, toggle,
  input, button, link; every select, menu, dialog and disclosure, up to three of the rest per class, the
  skipped ones counted under `unobserved`) and viewport: rest, hover, keyboard focus (whether
  `:focus-visible` shows), open (the panel's role, items, selected item, an item hovered), selected (another
  tab or toggle picked), filled (an input typed into), a tooltip if one shows; each a clipped screenshot plus
  what changed in paint. Open panels and the page carry their **insets** (how far content sits from each box's
  edge, in the site's own spacing steps: `hooks/scripts/lib/inset-lib.mjs`), so "their select's chevron sits
  12px in" is a number. Loading frames come from a throttled first paint. Empty states need a record with no
  data, so they are listed `unobserved` for the walk to open by hand. **Data marks** (a chart's nodes, bars
  and points, a table's rows: anything with a click or hover of its own, two per kind) record rest, hover
  (the tooltip or detail that showed) and picked, with the chart around them and `drew`: how many elements
  the pick added, removed or restyled. Umami's journey draws its lines only once a node is picked; at rest it
  is columns of boxes (DISC-516). `capture-motion.mjs` likewise hovers one of each kind of target (link,
  button, tab, row, summary, chart mark, pointer card), up to 40, not the page's first 12 links. Signed-in
  screens: `--profile <dir> --headed` once to sign in, then the same script (PRODUCT-WALK.md § 3).
