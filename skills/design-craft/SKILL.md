---
name: design-craft
description: >-
  Use when building, changing or reviewing anything users see (page, component,
  overlay, hover state, layout, type), wiring tokens or theme, checking conformance
  with @jhd/design-system, or to make it look right, feel premium or polish this UI:
  its tokens and components first, checked visually.
---

# Design Craft

A design system tells you *what* exists. This skill is *how* to wield it — on any project.

Read [references/TECHNICAL-DESIGN.md](references/TECHNICAL-DESIGN.md) for the
browser/rendering-pipeline laws below the design system (font/paint pipeline, focus under
`forced-colors`, print, viewport/platform meta) — distilled from the ratified
`technical-design-spectrum-2026-08-11` report, with acceptance criteria and DO/DON'T pairs.

## The one rule — nothing raw, ever
Every value in shipped UI references the system: a **token / variable**, a **shared style**, a **shared component**, or a **block** (a composed, reusable section). No hardcoded colors, spacing, type, or one-off markup — **a raw value is a bug, not a shortcut.** If what you need isn't in the system, **add it to the system, then reference it** (see *System changes are deliberate*). This holds regardless of which design system the project uses — it's the rule beneath all the rest.

## The composition ladder
Build only by climbing this ladder — each rung composes the rung below, never reaching past it to raw values or one-off markup:

**tokens → styles / utils → components → blocks / modules → page templates**

- **Tokens** — the design variables (colour, spacing, type, radius). The *only* place raw values live.
- **Styles / utils** — shared utility classes & helpers, built from tokens.
- **Components** — single-purpose reusable primitives (button, card, input), built from styles + tokens.
- **Blocks / modules** — composed, reusable sections (a header, a goal list, a run panel), built from components.
- **Page templates** — layouts that arrange blocks.

**The composition rule: every page is blocks within a page template — never raw markup dropped onto a page.** If a page needs something that isn't a block yet, build the block (from components, from tokens), then place it. A one-off chunk of markup on a page is the same bug as a raw colour value.

**Responsive by construction.** Every rung from components upward is built to render responsively — a page template flexes only because the blocks and components beneath it already do. Responsiveness is designed in at the component level, never bolted onto the finished page. (Verify at real viewports — see below.)

## Adopt, don't transliterate
When you move UI onto a design system, adopt its **conventions and real components** — don't carry the old system's quirks across. A like-for-like swap that preserves one-off corner radii, ad-hoc shadows, or bespoke reimplementations of things the system already provides (charts, tables, hover-cards, avatars) is the bug, not the goal. Use the system's component for the job; match its radius scale and elevation; delete the local idiosyncrasy. If you catch yourself preserving a "load-bearing" override, question whether it's truly load-bearing or just inherited drift — default to the system's convention.

**Hard rule — never hand-roll what the system provides.** UI comes from the repo's design system (controls, surfaces, tables, charts, shells, states, blocks), never the browser's own element or a hand-built one (Jarrad, 14 Dec 2026, on Tally's native selects: "we haven't actually used the component available already… the dropdown is just an example"). Before each new piece, search the system for it (React Bits Pro: `recommend`, `search_library` or `plan_page` for a page; shadcn: `npx shadcn@latest search`), then install and compose what it has. Each UI file opens with a comment line `system: <the components and blocks it imports>`; a piece the system lacks goes on `custom: <what and why>`, only once the operator agreed it; a registry install says `system: installed @<registry>/<item>`. With a `components.json`, `system-source-gate` refuses a new UI file lacking a true record or a search since the last, and any added native control; the commit gate does the same for files written through Bash; `hooks/scripts/system-source-check.mjs --repo <path>` lists what is already in place. A native element the operator agreed is marked `system-exempt: <why>` on its line. Integration glue wiring a piece to data is not a custom piece.

## On arrival in a project
1. **Find the system.** Locate this project's design system + usage guide (check the repo: `AGENTS.md`, a tokens/design dir, a `shared/` foundation). Read it before touching UI. The systems this plugin carries:
   - **JHD web** (`@jhd/design-system`: portfolio, Skillz, any JHD web product) — [references/jhd-web/JHD-WEB.md](references/jhd-web/JHD-WEB.md): its Figma-named tokens, Action/Badge, the panel kit, setup and conformance.
   - **House design system** (React Bits Pro + Geist: tools and every project except the portfolio) — use Pro's real source, never a look rebuilt from previews or screenshots. Pick with the `react-bits-pro` MCP server (this plugin connects it with `REACTBITS_LICENSE_KEY`): `recommend`/`search_library`, then `get_item` for props. Install with the shadcn command its `install_command` gives, after adding both `@reactbits-*` registries it names to `components.json` (the key comes from the environment; never write it to a file). A 403 "Vercel Security Checkpoint" from `pro.reactbits.dev` is their bot check, on and off: wait its `retry-after`, retry once, then run the install on the Mac. No MCP tools, or it refuses the key: say so. Never rebuild. Source stays in that private product repo (licence: never the vault, a public repo or a shared library).
   - **Native** (Capture.app) binds the same Figma variables in Swift, not a CSS copy (`fleet/rulings/jhd-design-system.md`); **Figma plugins** stay Figma, out of scope here.
2. **Reach for what exists first.** Use the project's tokens, components, and patterns. "Almost the same but slightly different" is the enemy — use the system as-is or extend it; invent only with a stated reason.

## The visual bar (design-review / explicit look-right)

Applies on **design-review** or when the brief explicitly asks to look right / match feel —
**not** the merge gate. Standing build still enforces **nothing raw,
ever** (tokens/components only).
- **Hierarchy is visible** — a stranger can tell primary/secondary/tertiary in two seconds.
- **Spacing is intentional** — from the scale; no stray gaps, nothing crammed.
- **Alignment is ruthless** — everything to a grid / baseline / shared edge.
- **Type has a system** — sizes/weights/line-heights from the scale, not per-component.
- **Density matches context** — dashboards dense, marketing breathes, forms have room.
- **Polish the defaults** — empty / loading / error states get the same care as the happy path.
- **Self-explanatory UI** — extra explanation on shipped UI is the defect; fix the UI (a caption is one shape of that defect).

## Verify before done (visual-truth)
Render the surface at real viewports (desktop + mobile) — don't approve UI from a code diff alone. Name the surface + viewport you checked, the system pieces reused, and any addition proposed. `system-source-check.mjs --repo <path>` exits 0, or each finding is swapped for the component it names.
**Nothing jammed against an edge:** `hooks/scripts/inset-check.mjs --url <the built page>` measures every box at rest and with each overlay open (a select's listbox, a menu) against the page's own spacing step, and exits 1 on a chevron against its trigger's border or buttons touching a canvas's edge. Done means exit 0, each finding fixed as it says (the inset from the system's spacing tokens).

## Config panels
A config, knob or tuning panel defaults to the house config-panel standard (`config-panel.md` in jhd-design-system, derived from the live jarrad.design/hoverboard panel) — compose it, never fork it (`config-panel-standard-and-nice-motion-2026-10-05`).

## Rules every system shares
- **Name by role, not by value** (`--content-default-primary`, not `#333`); pair each foreground with its background and check WCAG AA per pair in both themes; one source per axis (one radius root, one spacing scale, one type ramp).
- **Dark mode is a token swap**: tokens declared once, a theme class flips values; never per-component `dark:` colour overrides.
- **One implementation per component or block.** Each design component maps to one file; routes, blocks and animation wrappers compose that instance, never re-render its markup or restate its text styles. Variation goes through its props/variants, matching the export's variant axes. A conform job names the **design**, not a file: find every rendering of it in the repo (grep the style classes, the slot names, any file duplicating the markup) and conform all of them (ruling 2026-09-14).
- **Components only in their defined states** (**activated** persists; **pressed** is momentary, gone on release). A state the system doesn't define is flagged to the operator as a question, never kept or added silently (`2026-10-18-pressed-vs-activated`).
- **Diff-scoped literal gate.** A new literal in the diff equal to a value the system's `tokens.generated.css` already has a token for fails the job: `hooks/scripts/token-literal-diff.mjs --tokens <tokens.generated.css> [--repo <path>]` (exit 1 names `file:line` and the token). Pre-existing literals elsewhere stay parked.

## System changes are deliberate
Need a new token/component? Propose it as a system change with rationale + where else it's reused — don't quietly inline a one-off. A question about a system value raised on one screen (a dim colour, an icon stroke) is offered as the global fix first: the token changes in the system, with its gate.

This is the universal layer. Each project's *specific* how (its own tokens + patterns) lives in that repo's usage guide — read it on arrival. Sits under `quality` (the bar).

A design job's definition of done: [DESIGN-JOB.md](references/DESIGN-JOB.md).
