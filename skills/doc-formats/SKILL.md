---
name: doc-formats
description: >-
  Use before writing a typed markdown document (a SCOPE or DOCUMENTATION file, a
  feature card or inventory) or when a skill needs a document's canonical shape;
  it says which skill owns each template. Vault filing is vault-write.
---

# Doc Formats

**Single source of truth for document shapes** — every skill that produces a typed
markdown artifact uses a template from here, not ad-hoc headings.

Read [references/REGISTRY.md](references/REGISTRY.md) (which template, and which artifacts a sibling skill
owns) and [references/NAMING.md](references/NAMING.md) before writing; [references/DOS-AND-DONTS.md](references/DOS-AND-DONTS.md) holds the branch cases.

Three rules: a template's headings are fixed (fill them, never rename one); every artifact class has
exactly one owning skill; a task is a dispatch brief, never a markdown file.

Templates live in `templates/` next to this file.

---

## Template index

| Template | Use when | Owning skill |
| -------- | -------- | ------------ |
| [SCOPE.template.md](templates/SCOPE.template.md) | Discovery scope — confirmed/assumed/open, before shaping | `discover-scope` |
| [feature-docs/](templates/feature-docs/) (README, INVENTORY, CARD) | Every product repo's how-it-works docs: a start page, an inventory mapping each module to one feature, and one card per feature, in `docs/features/` | any skill shipping product code |
| [DOCUMENTATION.template.md](templates/DOCUMENTATION.template.md) | A cross-cutting subsystem no single feature owns (deploy, styles) | any skill writing docs |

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

See [references/NAMING.md](references/NAMING.md) for the exact path per artifact: feature docs and
DOCUMENTATION in the product repo's `docs/`; a scope in the vault, filed with `vault-write`.
