---
name: capture-figma
description: >-
  Use for match the figma, a fresh sync, or a pasted figma.com URL: read
  variables, anatomy, variants and copy into buildable truth. A built page that
  differs from its design is audit-build; a handoff export is handoff-to-code.
---

# Figma Extraction

**Who runs this:** the thread that owns the build or design job. It names file key + node id and reads via REST in cloud (`curl api.figma.com`, proxy-authenticated, no token; script names in [JOBS-AND-TOOLS.md](references/JOBS-AND-TOOLS.md) § REST node job). A subagent gets no Figma MCP.

| Reference | Holds |
| --- | --- |
| [READ-ORDER.md](references/READ-ORDER.md) | the six-step law in full, per-level descent, values arbitration |
| [JOBS-AND-TOOLS.md](references/JOBS-AND-TOOLS.md) | job mechanics, `figma-node.mjs`, known limits, Cloud/Mac sync |
| [READ-STEPS.md](references/READ-STEPS.md) | Steps 1-4, the four-layer model, the tool-call order |
| [DELTAS-AND-ARTIFACTS.md](references/DELTAS-AND-ARTIFACTS.md) | change taxonomy, the two artifacts, recapture |
| [plugin-constraints.md](references/plugin-constraints.md) | the plugin's build constraints |

## Read order — the law, before any other step

Operator-ratified 2026-08-26 (vault: [[figma-read-sequence]]). **Every** read — component,
template, block, whole file — runs these six steps in order, whichever job supplies the
mechanics ([READ-ORDER.md](references/READ-ORDER.md)).

1. **Name & context first** — what the node name alone encodes, before any other call.
2. **The glance** — identity + composition inventory in one sentence, from name + layer list.
3. **Place it on the opinion gradient** — primitive / component / block / page layout ([[design-system-opinion-gradient]]) decides what it may mean.
4. **Descend, each level against its own truth** — "what is it made of?": grid, composition, placement, slots, sizing chains, states, copy, all as structure before any number.
5. **Values last.** **When a `design-handoff` + `design-system-handoff` export pair exists for the target, the values pass is not run here at all — load `handoff-to-code`**, which owns every binding and the deviation table.
6. **Relations & responsive story** — where the target is consumed, in prose.

Two rules decide whether a values read is honest:

- **No naked px.** Every dimension is its **bound variable name**, resolved value in parentheses, tagged **[proven: boundVariables]** or **[inferred: emitted var()]** — never a naked number ([[no-naked-px]]: "i don't ever add fix px in designs" — operator). An unbound value is a read failure to walk deeper on, or an authoring slip to surface — never neutral data.
- **Inference never convicts an unbound verdict.** A missing `var()` in emitted code is a **false negative**; only REST `--raw` `boundVariables` convicts.

**A "read" that opens with `get_variable_defs` and can't first state what's being built and what it's made of is not a design read — it's a values dump**, and gets sent back however accurate the numbers are.

## Rule zero — operator-supplied Figma renders are 2x retina, always ÷2

Divide every measurement taken off an operator-supplied PNG by 2 before it becomes a px value. Procedure: [READ-ORDER.md](references/READ-ORDER.md) § Rule zero.

## Job and rung order

One ordering, owned by [JOBS-AND-TOOLS.md](references/JOBS-AND-TOOLS.md): a Design Handoff export pair first (`handoff-to-code`), then REST, then MCP, then the sync bank JSON. Pick by what you are reading, not by habit.

**Code Connect is explicitly OUT** (operator ruling, 2026-08-25). Each consuming repo keeps a Figma-name → code-name mapping table instead.

## No export — read annotations, interactions and props live

The export pair stays the contract (`handoff-to-code`). **No export:** read annotations,
prototype interactions and component props live (MCP + REST) and name what the job cannot
return. **Export exists:** spot-check live annotations against its `annotations[]`; a mismatch
is a finding before the build. Mechanics: [JOBS-AND-TOOLS.md](references/JOBS-AND-TOOLS.md) § No-export jobs.

## Export shape — read it in `handoff-to-code`

What an export carries beyond a flat token list — stable `id`s, typed prop schemas, per-variant layer `bindings`, per-variable `responsiveBehavior` — and how it becomes code lives in **`handoff-to-code`**; load it whenever an export pair exists for the target.

## Copy job — mandatory, equal to variables and geometry

Text is a fifth layer, not a footnote. Copy is never waved through as "just a content difference" — **that exemption is never available.** Read the top-level `copy` array as a full inventory, and a copy delta from `changes.jsonl` as you would a `layer_binding_*` delta. A copy section with zero findings still exists and says so.

## Template-layout job — read layouts, not just component inventories

A template read applies the four-pass page-layout contract to **the whole template frame**, never the region that prompted it; sibling-frame states are first-class.

## Operator-intent rule

When the operator says a design file was updated, that outranks a historical ruling the bank might seem to confirm. Recapture that layer; never verify-then-dismiss against stale history.

## Verification rule

Emission questions (does this token reach rendered output?) are answered by **curling served CSS from a fresh client**, never a stale tab or cached preview. Artifacts **diff exports**, never re-derive. A claim about "what changed" with no fresh export behind it is not verified.

## Coverage is a ledger, not a findings list

Every node read under the named file+node is one row in the **coverage ledger** — a node with no row is red, and per-device/per-variant variance is a row per mode, never one value. Rule and row shape: `qa-acceptance` § The coverage ledger.

## Semantics are never asked of the design file

Heading levels and element tags are decided in code (`markup-standard` owns the rule). Never file a memo asking a designer to annotate semantics; an export's `semantic(<tag>)` hint is guidance, not a spec.

## Plugin fixes land in the repo, not the in-app editor

A Figma plugin's source of truth is `figma-plugins/main/handoff/<plugin>/`: fix there, rebuild `code.js`, import from `manifest.json` (Plugins → Development). A dev plugin gets no PropsKit, so `ui.html` carries plain equivalents and `figma.showUI(html, { themeColors: true })` — a showUI option, not a manifest field. `ui.html` changes need a re-run, `manifest.json` changes a remove + re-import.

## Translate, never transcribe

Map a measured Figma px to the nearest system step; a value between steps is a finding, never a hardcoded exception ([DELTAS-AND-ARTIFACTS.md](references/DELTAS-AND-ARTIFACTS.md) § Translate, never transcribe).

## Recapture and change tracking

A capture that can't be compared to the next one is half-done. The four recapture rules, the two output artifacts and the caveats: [DELTAS-AND-ARTIFACTS.md](references/DELTAS-AND-ARTIFACTS.md). Read a delta in the listener's vocabulary (per-mode changes, renames, `alias_repointed`, `binding_broken`/`binding_added`, `layer_binding_*`, `copy_*`), never ad-hoc prose.
