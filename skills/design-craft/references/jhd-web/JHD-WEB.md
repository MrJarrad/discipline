# JHD web — the design system Portfolio consumes (`@jhd/design-system`)

Part of [`design-craft`](../../SKILL.md): read on arrival in a JHD web product (portfolio, Skillz, any future web product) or when reaching for a value in one. This file is that system's **what**: Figma-named tokens 1:1, Action/Badge/`cn()` primitives, the shared package. The rules every system shares (nothing raw, extend the system, one implementation per component, defined states, dark mode by token swap, the diff-scoped literal gate) are design-craft's body and are not restated here; [`motion`](../../../motion/SKILL.md) is motion/feel.

**This is not a generic Vite + Geist + shadcn starter.** JHD web products consume the house package — they do not scaffold a parallel token contract.

## When to use

- Starting or reviewing **JHD web UI** (portfolio, Skillz, any future web product).
- Wiring theme / dark mode, or reaching for a colour, spacing, radius, or type value.
- Adding or extending a primitive (Action, Badge) or checking conformance.

## The contract — Figma names 1:1

Token names mirror Figma variables and styles exactly. Deviations are defects.

**Surfaces & content:** `background-default-*`, `content-default-*` (primary / secondary / tertiary and their pairs).

**Type roles:** `title-style1-*`, `body-style1-*`, caption roles — bind the **style**, not ad-hoc `text-lg`.

**Action & motion:** Action radii, motion tokens — same names in CSS and Figma. **Motion law**
(sequencing grammar, type enter, token-bound clocks) lives with the product, not the
plugin: `~/JHD/jhd-design-system/motion-law.md` (`MrJarrad/jhd-design-system`) — same
placement as the package tokens above. Reader load order: brief/capture law → house
design-system repo law → product doc → law unobserved. The [`motion`](../../../motion/SKILL.md)
skill reads and implements whichever law is loaded; it does not own any of them.

**Border tokens paint at whole CSS pixels.** Chromium floors a used border width to a whole
CSS px at **every** device scale — a `2.5px` token paints `2px` at DSR 1, 2 and 3; `1.5px`
paints `1px`. Layout geometry (`inset`, `padding`) does not floor. So half-pixel tokens stay
as authored, and any geometry that must **coincide** with a painted border rounds the same
way — `round(down, <token>, 1px)`, never a device-pixel step, which is wrong on retina
(measured 2026-09-16; Safari/Firefox unverified).

- **DO:** `--nav-hairline: 2.5px` for the border, `round(down, var(--nav-hairline), 1px)` for the ring that sits on it.
- **DON'T:** round the token itself to `2px`, or divide by the device scale.

**Spacers are margins.** A `SpacerVertical` / `SpacerTop` / `SpacerBottom` instance is a
design-time proxy for space **outside** a component, because Figma auto-layout has no margin.
First or last child of a block → `margin-block-start` / `-end` on that block, bound to the
instance's `space/spacer-*` token, never a literal; between two siblings → the frame's
`gap` / `row-gap`, token-bound. **A Spacer never renders a DOM node.** A block's own
`pad:$space/spacer-*` stays padding (operator ruling 2026-09-13).

**A `:root` token sheet imported later wins ties against equal-specificity theme blocks.**
CSS cascade order, not source order in your head, decides an equal-specificity collision — a
DS token sheet imported after a component's own theme block silently overrides it. Import the
token sheet into its own `@layer` (`layer(tokens)` or house equivalent) so unlayered
component theme rules keep winning regardless of import order (hoverboard,
2026-09-27 — `hoverboard-viewer-loader-lessons-2026-09-27` item 5).

**Consumers supply Suisse** via `--font-suisse`. Font files stay with each app — do not vendor font copies into the package.

## Where the system lives

| Layer | Source |
|---|---|
| **Package (SoT once extract lands)** | `@jhd/design-system` from `~/JHD/jhd-design-system` (`MrJarrad/jhd-design-system`) |
| **Interim contract (until package ships CSS)** | `~/JHD/portfolio/main/src/app/globals.css` sections 1–11 + `action-base` / `badge-base` |
| **Composition example (not the system)** | Portfolio site blocks — NavigationHeader, list feed, case-study, print layouts |

**Do not vendor.** Import the package. Two web products on copied tokens is drift from day one.

**Site compositions are not the system.** Do not copy portfolio blocks into new apps as if they were primitives. Compose new screens from package tokens + Action/Badge; study portfolio for patterns, not for copy-paste markup.

## Principles

Naming by role, pairs, one source per axis and theming by swap are design-craft § Rules every system shares; the JHD naming convention in full: [naming.md](naming.md).

Generic token-tier theory and citations: [foundations.md](foundations.md). Do/don't summary: [DOS-AND-DONTS.md](DOS-AND-DONTS.md).

## Components

House primitives: **Action**, **Badge**, **`cn()`** — owned in the package once extract lands. Until then, portfolio's `action-base` / `badge-base` in `globals.css` are the living contract.

Before hand-rolling a primitive, check the package (or portfolio interim). Compose screens from system parts; build custom only when the system genuinely lacks it and the operator agrees.

**Application UI uses the panel kit** (ruling `2026-10-15-application-ui-uses-panel-kit`): review try-out panels and pills, Canvas and future tools take `@jhd/design-system` `src/panel-kit.css`; the site's visitor-facing UI keeps Action/Badge. Detail: [components.md](components.md).

Component conventions (CVA, `data-slot`, focus ring): [components.md](components.md), [building-components.md](building-components.md).

## Starting a JHD web product

Follow [references/setup.md](setup.md): add `@jhd/design-system` as a dependency from `~/JHD/jhd-design-system`, wire `--font-suisse`, import package CSS — **do not** scaffold Vite+Geist+shadcn as the JHD path.

## Reference instance — portfolio

`~/JHD/portfolio/main` is the living **composition** example: how tokens and Action look in production. Token **source of truth** moves to the package when CSS lands; until then read `src/app/globals.css` sections 1–11. Details: [references/portfolio.md](portfolio.md).

## Conformance & review

Run the [conformance checklist](conformance.md).

Multi-brand / reskin (Orbit ramps): [theming.md](theming.md) — only when a second brand is real, not for one-off pages.
