---
name: doc-formats
description: >-
  Use before writing a typed markdown document (a SCOPE or DOCUMENTATION file) or
  when a skill needs a document's canonical shape; it says which skill owns each
  template. Vault filing is vault-write.
---

# Doc Formats

**Single source of truth for document shapes** in the repo — every skill that produces a typed
markdown artifact uses a template from here, not ad-hoc headings (see [references/REGISTRY.md](references/REGISTRY.md)).

Read [references/GLOSSARY.md](references/GLOSSARY.md), [references/DOS-AND-DONTS.md](references/DOS-AND-DONTS.md),
[references/REGISTRY.md](references/REGISTRY.md), and [references/NAMING.md](references/NAMING.md) before writing.

Templates live in `templates/` next to this file.

---

## Template index

| Template | Use when | Owning skill |
| -------- | -------- | ------------ |
| [SCOPE.template.md](templates/SCOPE.template.md) | Discovery scope — confirmed/assumed/open, before shaping | `discover-scope` |
| [feature-docs/](templates/feature-docs/) (README, INVENTORY, CARD) | Every product repo's how-it-works docs: a start page, an inventory mapping each module to one feature, and one card per feature, in `docs/features/` | any skill shipping product code |
| [DOCUMENTATION.template.md](templates/DOCUMENTATION.template.md) | A cross-cutting subsystem no single feature owns (deploy, styles) | any skill writing docs |

**Not templated here — owned elsewhere, see [references/REGISTRY.md](references/REGISTRY.md):** the shaped
project doc (`shape-stress`, six sections), CONTEXT.md (`define-terms`, glossary only), ADRs
(`define-terms`, `docs/adr/NNNN-slug.md`), and prototype NOTES.md (`prototype`).

---

## Workflow

### 1. Pick the format

Use [references/REGISTRY.md](references/REGISTRY.md) — one template per artifact, and confirm no sibling
skill already owns this artifact's structure before reaching for a template here. Do not mix a
DOCUMENTATION doc's sections into SCOPE or invent a new artifact class when an existing one already fits.

### 2. Copy the template

Read the full template file. Preserve **all headings** — populate them; use `N/A` or `-` for empty
optional blocks.

### 3. Write

- Follow the content rules of the **calling skill** (e.g. `discover-scope`'s gather/research/validate
  cycle for SCOPE content).
- This skill owns **structure and naming**; calling skills own **process** and the quality bar
  (`quality`).
- No file paths in doc bodies except in a dedicated pointers section (see `REGISTRY.md`).

### 4. Save at the canonical path

See [references/NAMING.md](references/NAMING.md) for the exact `docs/` path per artifact. Fixed-slot
artifacts (SCOPE, CONTEXT) get an UPPERCASE filename; many-per-project artifacts (DOCUMENTATION, ADR) get
a dated or kebab-case filename.

---

## Related

| Skill | When |
| ----- | ---- |
| `discover-scope` | SCOPE content rules — this skill only supplies the template shape |
| `shape-stress` | Owns the shaped project doc's six sections — don't template that here |
| `define-terms` | Owns CONTEXT.md and `docs/adr/` — don't template those here |
| `prototype` | Owns the prototype NOTES.md verdict capture |
