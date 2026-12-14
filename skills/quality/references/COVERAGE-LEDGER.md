# The coverage ledger — one row per contract item

Part of `quality` § The acceptance gate: the ledger a component- or system-sized job returns, written before the work. The reviewer reads it as input (`merge-review`).

**Ledger depth follows size class** (`doer-rules.md` § Size class): **line** — one row, no
ledger; **component** — the full coverage ledger below plus its covering tests; **system** —
today's full process. Naming the wrong depth for the class is a defect, not a shortcut.

**Enumeration is the gate.** A list of what went wrong cannot show what was never looked at:
the return carries a **coverage ledger** — one row per item in the job's contract, written
**before** the work, not assembled from the findings afterwards.

| item | source ref | built at `file:line` | measured value | mode | status |
| --- | --- | --- | --- | --- | --- |

- **A contract item with no row is red.** Not an omission for the reviewer to catch.
- **Status carries the deviation** — met · deviated (with the ruling ref) · not-built ·
  unreached. There is no second table of deviations.
- **Variance never collapses.** Where the contract states a different value per device, page,
  state or mode, that is a row per mode (or a filled mode column); one literal covering
  several contract modes is red even when one mode measures right.
- **Measured means measured** — read off the running build, never copied from your own source.
- **Tokens carry a `mode` column** — light/dark/bttf (or whatever modes the contract
  declares); a token row with the column blank or collapsed to one mode is the same
  variance-collapse defect as a missing per-device row.

## The eight row classes

**Every ledger, at component or system depth, carries all eight classes — each present with
its rows, or marked "none in scope."** A class silently dropped is the same defect as a
missing row (operator ruling 2026-09-21, `eight-class-ledger`: the nav rebuild's "complete"
ledgers covered classes 1–2 only; misses on tokens-per-mode, copy, behaviour and absence
reached the live site).

1. **Geometry and placement** — per device.
2. **Tokens** — per mode (light/dark/bttf column, see above).
3. **Copy** — every text string in the export and its layout examples, export vs built, per
   route.
4. **Links and targets** — href, mailto, clipboard payloads.
5. **States, variants and prototype flows** — per instance.
6. **Behaviour annotations** — every Interaction/Development note as a row with its proving
   test or probe.
7. **Semantics and a11y hints** — `markup-standard`'s accessibility pass, a row per criterion.
8. **Absence** — every retired lock row and every node the new export removed, proven not
   present by test or grep, never assumed from the diff alone.

**Interactive UI is verified by operating it, not by looking at it** (`ui-controls-never-clicked-2026-10-05`:
a rebuilt panel passed on screenshots, a pixel diff and an every-knob-has-a-row test while every
dropdown was broken). A job that builds or rebuilds interactive UI carries **one class-5 row per
control type it ships** (select, toggle, slider, input, button, menu, tab, whatever is there), each
driven with **real mouse and keyboard input** against the running build, asserting the effect: it
**opens, picks, applies** (the value changes and the thing it governs responds). Screenshots and pixel
diffs prove look, never function; a control type with no driven row is a missing row, red.

**On a look thread the ledger's measured rows and pixel proof run after the operator's yes** (`doer-rules.md` § Fixed evidence return).

The reviewer's spot check takes at least one row per class (`skills/merge-review/references/reviewer-evidence-and-floor.md` § Evidence).

What an *item* is, per contract — the skill named owns the specialisation, this section owns
the rule and the row shape:

| Contract | One item is | Skill |
| --- | --- | --- |
| Design Handoff export pair | every node id in scope, plus composition per page × state × device | `handoff-to-code` |
| A live Figma file + node | every node read under the named file+node | `capture-figma` |
| A captured website | every captured region and measured token | `capture-website` |
| A product or competitor review | every page, section and function: walked, or not covered and why; every page, navigation pattern and panel control: called adopt, improve or skip | `research-synthesis` + `capture-website` |
| A motion source | every cue and its timing | `capture-motion-source` |
| Plain code, native, docs | every acceptance criterion on the brief | `quality` § The acceptance gate |
