# Markdown naming — doc-formats

Canonical rules for **delivery artifacts** and **templates**. `doc-formats` owns
structure and naming; each artifact's owning skill (see `REGISTRY.md`) owns content and process.

---

## Artifact filenames

### In the product repo

| Artifact | Filename | Path | Owner |
| -------- | -------- | ---- | ----- |
| Feature docs start page | `README.md` | `docs/features/README.md` | template: `doc-formats` |
| Feature inventory | `inventory.md` | `docs/features/inventory.md` | template: `doc-formats` |
| Disagreements | `disagreements.md` | `docs/features/disagreements.md` | template: `doc-formats` |
| Feature card | `<feature-slug>.md` | `docs/features/cards/<feature-slug>.md` | template: `doc-formats` |
| Documentation | `{topic-kebab}.md` | `docs/memory-view.md` | template: `doc-formats` |
| Context | `CONTEXT.md` | repo root, or `{area}/CONTEXT.md` | `define-terms` |
| Prototype notes | `NOTES.md` | `docs/prototypes/{slug}/NOTES.md` | `prototype` |

### In the vault (filed with `vault-write`)

| Artifact | Path | Owner |
| -------- | ---- | ----- |
| Scope | `projects/<name>/artifacts/<slug>-scope.md` | `discover-scope` (template: `doc-formats`) |
| Shape | `projects/<name>/artifacts/<slug>-shape.md` | `shape-stress` |
| Decision | `projects/<name>/decisions/` | `define-terms`, `vault-write` |

Not templated as markdown at all: **issues/tasks** — see `REGISTRY.md`.

---

## Skill templates (`templates/`)

| Kind | Pattern | Examples |
| ---- | ------- | -------- |
| **Artifact body** | `{ARTIFACT}.template.md` | `SCOPE.template.md`, `DOCUMENTATION.template.md` |

The artifact token in a template's filename is UPPERCASE and matches the output artifact class.

---

## YAML frontmatter

### Required on every delivery artifact templated here

```yaml
---
artifact: scope | documentation
slug: kebab-case-identifier
last_updated: YYYY-MM-DD
---
```

### Common optional fields

| Field | Values | When |
| ----- | ------ | ---- |
| `title` | Human string | scope, documentation |
| `status` | e.g. `discovering`, `shipped` | pipeline state, if the calling skill tracks one |
| `audience` | `developers` \| `stakeholders` \| `ai` | documentation |

### Do not use

| Avoid | Use instead |
| ----- | ----------- |
| `type: scope` | `artifact: scope` |
| `project:` alone | `slug:` (matches `discover-scope`'s and `shape-stress`'s own vocabulary) |
| `updated:` | `last_updated:` |

### Headings (H1)

Pattern: `# {Artifact label} — {title}`

Examples: `# Scope — Inventory sync`, `# Wave 6 — Memory + capture` (shape doc's own convention, owned by
`shape-stress`).
