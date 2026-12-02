# The steps in full

The detail behind each step of `SKILL.md`: commands, flags, verdict handling and worked cases. The rules and the law sentences stay in `SKILL.md`; this file is read when a step's command or edge case is in play.

## The export is a set, in full

The Design Handoff export is made by **`design-handoff-script`** from a Figma link (the
plugin's in-Figma export is superseded); you may run it yourself when you hold a link and a
token. What belongs to the layer and REST cannot read (annotations in full, line caps, measurements,
a section's radius, instance property order) comes from a **live read** of the layer that you make
first, through Figma MCP — never from the Design System Handoff export. It joins one Design System
Handoff export per source file — this file and each library the layer uses, by key, for the
variables and styles only. That **set** is the contract: the pair below means the brief plus every
export it names. Command, joins, `linkRun` codes, spec index: `references/export-set.md`.

## Brownfield, in full

When the project already has its own tokens and components and no Design System Handoff
export exists for its design file, the brief is the set: its token rows carry each variable's
CSS name and mode values, its component list each component. When one exists, give it —
`SET_MEMBER_MISSING` still stops you.

`handoff-css match --handoff <design-handoff>.md --src <code paths…> --rulings <ruling table>.md`
proposes, for every variable and component, the closest existing code match with its
evidence (name, value, usage) and a confidence, and lists every item with no match.
**A proposal is a question, never a binding.** Each item is ruled in the project's ruling table
— `use` a code name, add the brief's name as `new`, or `skip` — and the next run reads that
table back; a `use` whose code has gone is `RULING_STALE` and is ruled again. Step 3 then binds
each variable to its ruled name. Output shape, confidence rules and the table:
`references/brownfield.md`.

**Done when** `match` exits 0: every item ruled, none stale.

## Raw values in brownfield

A design link run through
`design-handoff-script` needs no Design System Handoff export when the layer binds no variables
(link, live read and the project's code are enough), and its link-run file lists every value not
bound to a variable (`unboundValues`). `handoff-css match --export <design-handoff>.json --src <code paths…>
--rulings <ruling table>.md` matches each to the project's own token of the same kind, by value:

- **Built with a token** — a colour you can't tell apart from the token (ΔE < 1, alpha equal), or a
  number within half a pixel of one. If several tokens qualify, the closest (then lowest name) is built and
  the report names the others (`tie-picked`). Build the token; the row is listed so the person can overrule
  it with a `keep` row.
- **Needs your call** — a slightly-off colour (token suggested), a number between two steps (both
  neighbours named), beyond the scale, or no token of its kind. **Build the exact value and
  write a deviation row (`assumed-ask`, `ruling ref` the raw row's `figma`) — never stop, never round
  it to a neighbour.** Ask once, as one table, with the suggestions as the recommendation; a `use` or
  `keep` row in the ruling table settles it on the next run.

Listed raw values never fail `match` (exit 0): a listed value is a deviation row, not a stop. The
variable rule above stays: for a variable, a value alone is never a proposal. Tolerances,
output and rows: `references/brownfield.md` § Raw values.

## Inputs — four required, one optional

| Input | What it is |
| --- | --- |
| `design-handoff-*.md` + `.json` | Layer brief: node tree, sizing chains, props, Build standards, changelog. Made by `design-handoff-script` it is exactly the plugin's; the script's own notes (**findings**, sources, asks) are beside it in `design-handoff-*.link-run.json` and `.md`, which `validate` finds on its own. A brief made before 0.16.0 holds them inside (`linkRun`). |
| `*-design-system-handoff.json` | Companion, one per source the brief lists: every variable's `codeSyntax`, mode builds, `responsiveBehavior`. |
| `handoff.config.mjs` | Consumer policy — schema versions, viewport units, aliases, paths. |
| Generated tokens + theme | The CSS the JSON produced — the only place a value is stated. |
| Generated style classes | `styles.generated.css` (schema 12+) — one class per style. Bind the class; never re-author its declarations. |
| Generated report | Audit trail; §10 names every warning. |

The fifth, optional input is the **ruling list**: decisions on top of the pair — blend modes,
behaviour, links, copy overrides. The pair wins over anything else there.

## Step detail

### 1. Prove the pair and the vendored export are the same system

Read identity first: markdown's schema version + companion block; JSON's `schemaVersion`,
`contentHash`, `fingerprint.designSystemStateHash`. The markdown's `state` and JSON's
`designSystemStateHash` must match, and JSON's `contentHash` must equal the companion's
`content` hash — one design-system state, not simultaneous export. A mismatch is a **stale-pair defect**: bring the set up to date yourself — run the command `validate` names, then validate again. Never build the newer half alone.

`handoff-css validate <design-handoff>.json <design-handoff>.md <every design-system-handoff>.json
--spec-index <index>.md` checks the whole set. An **error** means not yet one state: `STALE_PAIR`
names its fix — `design-handoff --regenerate …` when the brief is the older half, the run the
brief names when the export is; `SET_MEMBER_MISSING` names the export to add. A new export is
added with `handoff-css vendor <export>.json [<export>.md] --into design/handoff` — a new
`v<N>-<date>` folder, `latest` repointed to it — never copied into `latest/`, which writes
through the link into the version it points at. A **warning** is a
decision waiting on a human: carry it into your deviation table, and build.
`SCHEMA_NEWER_THAN_CHECKER` is one: the export is ahead of this checker — build, and note the
version. **The one thing to ask a person for is a Design System Handoff plugin run, named by file.**
`DS_EXPORT_OUT_OF_DATE` is that ask, ready to relay: variables cannot be read without the plugin. Each link-run finding is one of those warnings; its move is in
`references/export-set.md`. **A link-run finding is a reported item, never a reason to inline
a value.**

**Spec text comes from the live read when it carries it, else from the spec index.** A version 3
live read carries each spec's text and the brief prints it; otherwise the export lists each spec
without its text, and `validate --spec-index` prints the file that holds it — read it as part of the
pair. `SPEC_NOT_INDEXED` is a finding: name the spec and ask; never build from a guess of it.

**Done when** all three hashes reconcile for every set member, `schemaVersion` is one the
config declares, and every listed spec's file is read.

### 2. Regenerate, then read every warning

`handoff-css --config handoff.config.mjs --check` exits 1 on drift — red means stale tokens,
regenerate and commit first. A design system split across source files generates as one:
`paths.input` lists every file's Design System Handoff export (or pass `--input` once per file),
joined by variable key, so a library alias stays `var()`. A `MERGE_*` error names the two files
that disagree — re-export them from one state; never drop one to get green. Every command takes
the plugin's `.zip` in place of the `.json` and `.md` inside it. Read the responsive/aliases
report, one warning per row:

The responsive/aliases report, one warning per row:

| Code | Your move |
| --- | --- |
| `VIEWPORT_UNFLAGGED` | Build the px samples; file the missing description. Never hand-convert to `dvh`/`vw`. |
| `VIEWPORT_OUTSIDE_GROUPS` | Build the per-mode value — correct, fraction is outside any group. |
| `VIEWPORT_CLASS_WITHOUT_FRACTION` | Build the per-mode value. |
| `VIEWPORT_FRACTION_DISAGREES` | Report both numbers; description won, fix is a design-file edit. |
| `BUILD_CELL_CONTRADICTORY` | Build as generated — a plugin fix, not a code fix. |
| `UNCONVERTED` / `build.status: unresolved` | Build the raw value as generated; file the missing divisor against the plugin as a deviation — never hand-divide. |

### 2b. Write down how the system is built, before you touch it

Design systems are not all built alike: collections, name shapes, ramps and what a mode means are
each system's own. Read them from the system, never from a habit.

`handoff-css profile --export <design-system-handoff>.json --out <dir>` writes `system-profile.md` and
`system-profile.json`: collection roles, how names are put together, ramps with their own steps, mode
meaning, and every existing name. Keep both beside the work, and read the `.md` before judging anything
missing. `profile --check` exits 1 when the export has moved on; run `profile` again.

**Done when** `system-profile.md` sits beside the work and is read.

### 3. Map every binding to `codeSyntax.WEB` — an unmapped binding is a defect

Walk every `$variable` per node, find it in the set member that owns it (the brief's Sources
name which export covers each library's variables), take **`codeSyntax.WEB.value`**,
write `var(<name>)`.

- **`codeSyntax.WEB` is the name.** Not the variable's path, not a derived name, not one
  already in the stylesheet — unless a ruling chose it. In brownfield the name is the one the
  ruling table records: a `use` ruling's code name, or the brief's own CSS name for `new`.
- **An alias is not the name.** Bind the handoff's name — an alias hides which token you
  consumed.
- **No emitted token is a defect, not a guess.** If a binding maps to no custom property, stop
  and say which binding, which node, and why. Do not inline the value the export happens to
  show, and do not invent a token name for it. A name comes to exist only through 3b.

**Done when** every `$variable` has a `codeSyntax.WEB` name, or a deviation row saying why not.

### 3b. A need with no name — reuse, then add

A binding with no name (step 3), or a value the pair does not bind (step 4), is a need. **Reuse first;
add only when nothing fits.** Write the needs as a list (`schema/resolve-need.v1.schema.json`) and run
`handoff-css resolve --export <design-system-handoff>.json --need <needs.json> [--rulings <md>]`.
Verdicts, ranking, rulings and exit codes: `references/reuse-or-add.md`.

- `REUSE` closes the need: build that name. `RULED` closes it too: build the name in the ruling's `code`
  (a `use` row); a `skip` row carries no name, and a `new` row carries the approved name when it has one (below).
- `SIBLING`, `MISMATCH`, `NEW_NAME`, `RULING_STALE` are **one question** to the designer, with a
  recommendation. A new name is never yours to pick. A need that is only a name (no colour wanted) ends
  there: on the designer's yes, record a `new` row with the name in `code`. `resolve` then says `RULED`
  and the build keeps the raw value until the name exists. Once the designer has written the name into the
  file, take a new export, `vendor` it and run `resolve` again: it says `REUSE`, and you bind only then.
  `ramp` does not make a semantic name, so a name-only need never goes to it.
  A designer who declines the nearest name and wants a colour the system lacks goes to `ramp` too, and
  you ask for the anchor colour then. Record no `new` row for a need that goes to `ramp` alone: a standing
  row makes `resolve` answer `RULED`, with no name, before and after the write, and it would never say
  `REUSE`.
- `NEW_RAMP` means no colour in the system is near: add a **whole ramp**, never a single raw colour.
  `handoff-css ramp --export <design-system-handoff>.json --anchor <#hex> --for <semantic variable>
  --on <surface variable>` proposes the ramp in the system's own steps and the step each semantic colour
  uses per mode, with its contrast. You are fitting to existing ramps when `system-profile.md` lists
  colour ramps; with none, or when building a colour system from a brand palette, add `--from-scratch`.
  `--for` takes a semantic variable the export already has. When none takes the colour, that is a new
  name: it goes to the designer as one question with a recommendation, and meanwhile `ramp` runs without
  `--for` and proposes the primitive ramp alone.
- **Ask the name as one question:** generated name, or your own? Recommend keeping the generated one;
  `nameSource` says which was used.
- **Stop for a yes** on `ramp-proposal.md` (the name, the ramp, the step mapping) before any write.
  After the yes, write the patch into the file with the host's write tool for the source, following that tool's
  own instructions (worked case: `references/reuse-or-add.md`), read it back, then take a new export,
  `vendor` it, regenerate and run `resolve` again. With no `new` row standing for the need it now says
  `REUSE` and ranks the new name; bind only then. `RULED` instead means a row is still standing: remove it.
  (A `new` row that names the variable is the exception: see above.)
- Until a need is ruled, build the raw value as an `assumed-ask` row.

`resolve` exits 2 when a need is open: the report is written, and it is a question, not a failure. `ramp`
exits 2 when a semantic colour has no passing step: the report names it, so put that to the designer
rather than choosing. With no
Design System Handoff export (brownfield), `match` above is the path.

**Done when** every need is `REUSE` or `RULED`, or is one open question with its fallback row.

### 3c. A component or block that may already exist — reuse, then add

Before building a component or block the pair names (or one the layout needs), find out whether the system
already has it and how it builds such things. **Reuse first; add only when nothing fits.** No system is assumed:
what a component is called, how names are grouped, which properties it carries and how deeply components nest
are read from the exports, never from memory of another system.

1. `handoff-css components --export <design-handoff>.json [--export …] [--ds-export <design-system-handoff>.json]`
   writes `component-profile.md`: the components seen (a layer export lists only the components its layers use,
   so the count is "N of an unknown total" unless the Design System Handoff export, schema 20 or newer, is passed
   with `--ds-export`: it lists every component its file defines, so the count is "N of M"), how they are named, the properties they share, how deep they nest, and which token collections they
   bind. Keep it beside the work. Facts only; a tier or a gap is never a verdict.
2. Write each component or block the build needs as a list (`schema/resolve-component-need.v1.schema.json`) and
   run `handoff-css components --export … --need <needs.json> [--rulings <md>]`. Verdicts and the rulings table:
   `references/reuse-or-add.md` § Components. With `--ds-export`, the need is ranked against every component that export
   lists; without it, only the components the layer exports use.
3. `REUSE` and `REUSE_WITH_PROP` close the need: build the component as it is, setting only the properties the
   report lists. `RULED` closes it too. `PROP_GAP`, `SIBLING`, `COMPOSE`, `NEW_COMPONENT` and `RULING_STALE`
   are **one question** to the designer with a recommendation; a component is never added to the design file,
   and a new one never enters the code, on your own call. A missing property value is `PROP_GAP`: extend the
   component the system has, never fork it. `COMPOSE` builds from the existing parts and asks whether the
   composition becomes a named block.
4. On the designer's yes to a new component, record a `new` row, build it following the naming, property and
   tier pattern the report quotes, and add it to the code where the system's other components live.
5. Until a need is ruled, build a local, unexported component and mark it `assumed-ask`.

`components --need` exits 2 while a need is open: the report is written, and it is a question, not a failure.

**Done when** every component need is `REUSE`, `REUSE_WITH_PROP` or `RULED`, or is one open question with its
fallback.

### 4. Implement against tokens only, with the Build standards as the mechanism rules

The **Build standards** are the mechanism, not style advice. A right number produced by the
wrong mechanism is a defect.

1. Repeated property combinations → one named class, never re-declared or inlined.
2. Semantic structure — content *is* what the element says; headings follow document outline.
3. Token-first values — every `$token` resolves to a custom property; a matching literal is
   still a defect.
4. Component boundaries match the design — a `◆instance of` is the same component/props/
   boundary in code; never flattened, never split.
5. `[Grid]` frames are CSS Grid containers — children placed by `grid-column: span N`.
   `col-span(N/M)` maps directly. Widths computed from column maths are a defect even when
   they measure right.
6. Alignment is written from the container's `alignItems`/`justifyContent` and the child's
   `alignSelf`/`justifySelf` as stated, never inferred.
7. A Spacer instance never renders a DOM node — the export's `spacer(edge:start|end|both|mid)`
   marker says which: `start`/`end` builds as `margin-block-start`/`-end` (or inline) on the
   block it edges, `mid` (between siblings) builds as the container's `gap`, always token-bound,
   never a literal.
8. A component set's property `defaultValue` in an export is a display convention — Figma
   components are left "everything on" so the set shows all it can do — never the build
   default and never a deviation. Code defaults come from locked rulings and from the
   instances placed in the examples and pages; a ruling (e.g. no header overlay) sets the
   default, and the source-named prop stays exposed with that value set per route.
9. Annotations never restate or contradict a component property: a property is the only
   home for what it can express. Annotations carry motion, interaction and behaviour only;
   a note that lists a property's options or states its value is a defect, and code-only
   concepts (parallax, per-asset settings) are notes, never a requested source property.
10. A locked `aspectRatio` builds the ratio, never the fixed height — `schema-v9-hints.md` § Aspect lock.
11. **Every property the design source's panel shows is a ledger row, nested exposed ones included.** A schema-17
    brief opens its Design Summary with **Component Properties** (and `componentProperties[]` in the
    JSON): the component's own properties, then those of each instance it exposes, each with its value,
    the nested component's own default and its options. Every row is a property the design source's panel shows:
    being in the table, with its `source` (`own`, or `exposed` from a nested instance), is what says so —
    there is no separate "shown in the panel" column. One row of the table is one row of the return,
    keyed by node id and property; a table row with no return row is red, and `validate` refuses a table
    that leaves out a property the tree has (`PROPERTY_ROW_MISSING`). The table's **Build class** and
    **Follows to CMS** columns are proposals, never rulings: build on them, and every row marked
    `(open)` is an ask (`PROPERTY_CLASS_OPEN`) answered in chat — one question per property, with the
    proposal as its recommendation, never a reason to stop.
12. **A placed instance's settings are ledger rows, and what it changes is layout config the build carries.**
    A schema-18 brief adds **Placed Instances** to the Design Summary (and `placedInstances[]` in the JSON):
    every setting of every instance placed in the layout, at any depth, with the value here and the value the
    component ships at the same place. A setting not listed in the brief uses the component's own, so build the
    component's default for it and nothing more. Each listed row — a setting the layout changed — is a ledger
    row keyed by instance node id and property, built as the value here; a changed row with no ledger row is red,
    and `validate` refuses a JSON that leaves out a setting a placed instance has (`PLACED_ROW_MISSING`). The
    compare is against what the component ships, not the nested component's own default, so a value the
    component itself ships is not a change. `swappedHere` means a different component sits there: build it.
    A setting marked as not comparable (a library component) is a reported item, never a guess.

**Keyframes.** A brief made from a link has the layer's prototype transitions but not its keyframe
timelines. For a layer that has keyframes, read them from Figma's motion reader: `references/motion.md`.

**Done when** every node in scope is built and each standard applied or deviation-noted.

### 5. Copy is a job, not a detail

The **Content Outline** is the copy inventory; node lines carry each string verbatim.

- **`⚠ placeholder` is a defect, not a guess.** Name the node and ask; an invented headline is
  worse because it looks finished.
- **The newest pair wins over any prior record.** A comment or old audit is not evidence about
  current copy — read the changelog, build current strings.
- **A copy section with zero findings still exists and says so.** Silence is not a report.

### 5b. The brief's asks — each line says what to build

A brief from `design-handoff-script` ends with `## Asks`: the questions a build would otherwise
guess, answered in chat and never a reason to stop. The agent records each answer in the
answers ledger the script reads (`--answers`, keyed by the ask's key) and exports again; each line
then carries a status. **answered** — build the answer. **waiting on the source** — build the answer,
relay the note the line gives for the person to add in the source. **assumed** — build the suggestion.
**open** — no answer and no suggestion. **An open ask is a reported item, never a guess.** Name
it and ask; build nothing in its place. Every waiting, assumed or open ask is one row in the
deviation table. Ledger shape and statuses: the script's README.

When the person agrees to have the note put in the file, the agent writes it, and reads it back:
`references/write-back.md`.

### 6. Check the built CSS back against the pair

Before running it, enumerate every rendering of the export's nodes — grep for the style
classes, slot names, and any file that duplicates a component's markup — and run `conform`
against all of them. A pass on the component file alone leaves sibling renderings unchecked.

`handoff-css conform --export <export>.json --handoff <design-handoff>.md --tokens <tokens>.css
--css <stylesheets…>` flags what the pair does not state: an unpublished `var()`
(`UNKNOWN_NAME`), a device sample as a literal (`SAMPLE_PX_LITERAL`), column maths in place of
`col-span N/M` (`GRID_ARITHMETIC`), or shipped `⚠ placeholder` copy (`PLACEHOLDER_COPY`). Red
fails; amber is a deviation row with a reason. CSS only — markup is checked by hand.

In brownfield, pass the brief's JSON as `--export`, the project's token stylesheet as
`--tokens`, and each ruled `use` name declared outside it as `--allow-name`; each
`UNMAPPED_BINDING` that follows is a ruled item, and its deviation row cites the ruling.

**Done when** the run is red-free, or every red has a deviation row and a ruling.

### 7. Return a deviation table, and stop for a ruling on drift

One row per node whose value did not come straight from the pair, plus one per lock:

| element | Source binding | token used | value | status | ruling ref |
| --- | --- | --- | --- | --- | --- |

`status` is one of:

- **match** — built exactly as the pair states.
- **resolved-to-export** — the pair and prior code disagreed on a value; the export wins
  without asking. Ask only when the export binds no token where one is expected, or building
  the export's value breaks something — never over plain value drift.
- **unflagged-viewport** — a `VIEWPORT_UNFLAGGED` (or sibling); built as generated, the
  missing signal filed against the design file.
- **hand-authored-override** — the stylesheet declares the property, the generator reported
  rather than overwrote it.
- **assumed-ask** — built at the exported value while its ask is open, or from an answer still waiting on the source; an open question on the ledger at the exported value, never a stopgap or a lesser version;
  `ruling ref` is the ask's key (a need still open in 3b: its need id). An open ask is the same row with nothing built.
- **not-built** — the pair names the item and the build could not make it (an asset the export
  does not carry, geometry it does not state); nothing built, the cause in `value`.

Every unbuilt item is a row here: a "could not complete" list beside an empty table is a
missing table.

`ruling ref` cites the lock row or ruling that authorised a non-match. An empty `ruling ref`
on a non-match row is an unauthorised deviation.

An empty table means every item was built exactly — the expected outcome, not a suspicious one.

## Schema v9 node hints (export v11, 2026-09-12)

A schema-v9 brief adds hints beyond `col-span N/M` — grid `col()`/`row()`, `aspect`,
`semantic`, `interactive`, `states`, `a11y`, `position`, `@container`, `desc` — each one
mechanism rule. Full table and grammar: `references/schema-v9-hints.md`
(`schema/design-handoff.v9.grammar.md` is the grammar it reads). Rename ids and prop schemas: `references/export-shape.md`.

## Style classes (export schema 12+, 2026-09-12)

From schema 12 the companion states its own CSS: every style carries a `cssClass`
(`selector` + `declarations[]` already bound to `var(--token, fallback)`), every TEXT
style a type ramp v2, and a weight STRING its `fontWeightNumeric`. The generator writes
them to `styles.generated.css` verbatim (handoff-css P21/P22).

**Bind the generated class.** `<h2 class="title-style1-200">` — do not re-author its
font-size, line-height, letter-spacing or weight anywhere, and do not keep a
hand-authored `@utility` of the same name: Tailwind compiles `@utility title-style1-200`
to the same `.title-style1-200`, so the two are one selector from two files and the
report's §11 lists every such shadow for deletion.

Two class-level findings in §11 are **export defects, not yours to patch**:
`STYLE_CLASS_LITERAL` (a value frozen outside a `var()` that the style itself binds) and
`STYLE_CLASS_UNSCOPED` (a selector that is the style's bare leaf name). Report them; a
rewritten selector or an invented `var()` in your branch is a deviation.
