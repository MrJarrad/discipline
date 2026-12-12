# Registry — doc-formats

Which template to use — and, just as important, which artifacts are **already owned** by a sibling skill
and must not be re-templated here.

---

## Templated here

### SCOPE

**Template:** `SCOPE.template.md`
**Purpose:** Discovery scope — confirmed vs assumed vs open; pre-shaping.
**Owning skill (content/process):** `discover-scope`
**Storage:** the vault, `projects/<name>/artifacts/<slug>-scope.md`, filed with `vault-write`.

### FEATURE DOCS (every product repo)

**Templates:** `feature-docs/README.template.md`, `INVENTORY.template.md`, `CARD.template.md`.
**Purpose:** how the product works, fast for an agent: one start page, an inventory that maps every module
to exactly one feature, one card per feature (behaviour now, rulings verbatim, code, connections, tests).
**Storage:** `docs/features/{README,inventory,disagreements}.md` and `docs/features/cards/<feature>.md`
(jhd-portfolio keeps `docs/site/`).
**Update when:** in the same PR as any behaviour change; the merge gate (`card-gate`) refuses a mapped
module's change without its card, and a new module with no inventory row.
**Created when:** a new product's first code PR (`new-product`). Projects whose cards already live in the vault
(handoff toolkit, discipline, design system, hoverboard: `projects/<name>/features/`, checked by
`vault-card-check.mjs`) keep them there; do not start a second set in the repo. The merge call reads the paired
vault change: a vault branch named exactly like the code PR's branch, or a vault commit on main naming `<repo> #<n>`.

### DOCUMENTATION

**Template:** `DOCUMENTATION.template.md`
**Purpose:** Explain a cross-cutting subsystem or flow no single feature owns. A feature's behaviour goes on its card.
**Owning skill (content/process):** whichever job ships the feature.
**Storage:** `docs/{topic-kebab}.md`
**Update when:** the feature ships or its behaviour changes materially.

---

## Owned elsewhere — do not template here

### The shaped project doc

**Owning skill:** `shape-stress` — exactly six sections (Context, Exploration & References, Outcomes,
Acceptance Criteria, Constraints & Known Risks, Out of Scope). **Storage:** the vault,
`projects/<name>/artifacts/<slug>-shape.md`.

### CONTEXT.md and decisions

**Owning skill:** `define-terms` — CONTEXT.md is the glossary at the repo root (or one per bounded
context, via a `CONTEXT-MAP.md`). A decision is a vault decision note (`vault-write`,
`projects/<name>/decisions/`), never a file in the product repo.

### Prototype verdicts

**Owning skill:** `prototype` — a `NOTES.md` next to the throwaway code, capturing the question + answer.
**Storage:** `docs/prototypes/{slug}/NOTES.md`. Lighter than any template here; don't force the
DOCUMENTATION shape onto a prototype verdict.

### Issues

**Owning skill:** `issue-triage` — a task is a **dispatch brief** shaped via `issue-triage` and
`dispatch-brief`, never a standalone markdown file. There is no `ISSUE.template.md`.

---

## Cross-template rules

See [NAMING.md](NAMING.md) for filenames.

1. **One artifact = one template** — never merge SCOPE and DOCUMENTATION sections, and never re-template
   an artifact a sibling skill already owns.
2. **Headings are stable** — threads diff against the same section order.
3. **Assumptions tagged** — `[confirmed]` / `[assumed]` / `[open]` in prose or tables, matching
   `discover-scope`'s own tagging vocabulary.
4. **Links, not walls** — full URLs in an Exploration/References-style section; no dumped file trees.
