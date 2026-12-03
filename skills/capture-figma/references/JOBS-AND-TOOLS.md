# capture-figma — job and rung order, and REST mechanics

Which job and which rung answers a question, the `figma-node.mjs` command surface, the known live limits, the Code Connect ruling, and the Cloud/Mac plugin sync. SKILL.md points here for the ordering; this is how each rung is actually driven.

## Cloud vs Mac (plugin sync)

- **Mac** runs the Figma Capture plugin + `capture-listener` → writes
  `~/JHD/figma-plugins/main/capture-figma/captures/live/`.
- After each sync (or when Cloud must see the tip), run
  `~/JHD/vault/main/estate/publish-captures.sh` (or flat `~/JHD/vault/estate/…`)
  which banks + pushes `estate/captures`.
- **Cloud** fleet install symlinks the captures ground → `vault/estate/captures` (`~/JHD/captures`
  no longer exists as a standalone path since the 2026-08-25 estate split). Pull vault
  before reading if a mid-session publish just landed. Taxonomy: vault `estate/capture-tools.md`.
- Live Figma without local JSON needs Environment secret **`FIGMA_TOKEN`** (REST job) on the Mac.
  In a cloud session `api.figma.com` is proxy-authenticated and needs none (§ No-export jobs, Cloud route).

## Job and rung order

One ordering, stated here only. Read down; stop at the first rung that answers the question.

**Scripts.** `figma-node.mjs`, `figma-capture.mjs`, `capture-listener.mjs` and `capture-poll.mjs` live in `~/JHD/figma-plugins/main/capture-figma/listener/`; the discipline plugin carries no copy. They read `FIGMA_TOKEN` (Mac) or the proxy-authenticated `api.figma.com` (cloud).

0. **A Design Handoff export (Layer Brief), when one exists for the target: primary anatomy source, and the contract itself.** An operator-provided or banked per-layer anatomy brief (format: `projects/capture-figma/artifacts/layer-brief-plugin/` in the vault) answers anatomy and structure directly: per layer its name/type, placed instance props, sizing chain, layout direction and gap/pad as bound-variable NAMES, unbound literals self-flagged, per-instance deep links, and text/effect style names. Read-sequence Step 2 (the glance) and Step 4 (the descent) become interpretation of the brief. It does not replace the other rungs for screenshots, interaction/prototype data, copy classification and binding PROOFS (a flagged literal is a pre-surfaced finding; an unflagged binding is spot-verified via REST `boundVariables` when the claim needs [proven] rather than [inferred], see Step 5). No brief for the target: drop to rung 1.
1. **REST, when the node id is known or in any cloud session** (`FIGMA_TOKEN` exists, or cloud). No active-tab constraint, no lazy-page gaps, real `?version=` pinning. `figma-node.mjs` (`node` for a pruned subtree, `image` for a rendered PNG) for tree walks that would burn many MCP round-trips and for every export render: **`get_screenshot` on Claude Code returns text descriptions of the image, not pixels**, so a PNG export goes through the REST images endpoint or the desktop MCP bridge on Mac. `figma-capture.mjs versions` / `snapshot --version <id>` / `delta` for pinned structural diffs.
2. **Figma MCP, for a live selection or what REST cannot return.** `get_design_context` for composition/intent, `get_variable_defs` for the token graph (the only job reaching live variables without Enterprise), `get_metadata` for structure and variant matrices. The portability floor: any file the desktop app has open, nothing else installed; also the quick live check against whatever is on screen. A cloud subagent gets none of it.
3. **The sync bank JSON, for offline and mode-resolution work.** The Capture Figma sync plugin's banked export (`~/JHD/figma-plugins/main/capture-figma/captures/live/*.json`, or the vault mirror at `estate/captures/live/`) carries full mode coverage and the `copy` array; reach for it when working offline, resolving a value across every mode at once, or diffing via `changes.jsonl`. The exporter lives at `figma-sync/` (import `figma-sync/manifest.json` in Figma Development); each Sync POSTs the same payload to the **capture-ingest** Worker (`ingest-worker`, R2 + `jhd-vault` `estate/captures/live/`) when a Bearer is saved, and to the local **capture listener** (`POST /capture`, `localhost:4411`) when it is up. Optional `CAPTURE_AUTO_PUBLISH=1` runs `publish-captures.sh`.

**Known live limits, name them rather than rediscovering them:**

- **MCP page listing can miss canvases.** `get_metadata`/`get_design_context` walking a
  file's page list has been observed to omit pages that exist on the canvas. When a page
  count looks short, fall back to the REST depth-walk (`figma-node.mjs node <fileKey>
  <rootId>` with children expanded) to confirm the true page set before concluding a page
  doesn't exist.
- **REST `variables/local` is Enterprise-gated.** `figma-node.mjs vars` hits `GET
  /v1/files/:key/variables/local`, which 403s on non-Enterprise plans (the script detects
  this and exits 2 rather than fabricating a result). The live path for variables on a
  non-Enterprise file is the MCP `get_variable_defs` job, not REST.

**Code Connect is explicitly OUT** (operator ruling, 2026-08-25: Enterprise-only,
"quite expensive" — would replace the capture plugin if it were available, it isn't).
Do not reach for `get_code_connect_map`/`add_code_connect_map`. Instead, each consuming
repo maintains an explicit **Figma-name → code-name mapping table** (in-repo, e.g. a
`figma-code-map.md` or equivalent next to the design-system source) — an audit diffs
the capture's names against that table, it never re-derives naming conventions from
scratch. The capture-figma plugin (`~/JHD/figma-plugins/main/capture-figma`) stays the
house name-mapping truth; this table is downstream of it, not a replacement for it.

The steps below (Steps 1-4, the layer model, "The order," recapture) are written as the
MCP-only procedure — the portability floor. When a REST or listener job is available, run
the same conceptual stages (architecture → styles/variables → components → blocks) through
that job's output instead of MCP tool calls; the sequence and the operator rulings don't
change, only which tool produces each layer's data.

## REST node job — no active tab needed

For a single already-known node id, `figma-node.mjs` (same `FIGMA_TOKEN`
convention as `figma-capture.mjs`) reads it straight from the REST API — no desktop app,
no active-tab dependency, no risk of reading whatever tab happens to be focused.

- **`node <fileKey> <nodeId> [--raw] [--out path]`** — `GET /v1/files/:key/nodes?ids=`.
  Prints pruned JSON (vector geometry — `vectorNetwork`/`vectorPaths`/`fillGeometry`/
  `strokeGeometry` — stripped; structure, names, `boundVariables`, styles, layout props,
  and `absoluteBoundingBox` all kept) to stdout, or to `--out` if given. `--raw` skips
  pruning. `nodeId` accepts `572:46329`, `572-46329`, or a full figma.com URL's
  `?node-id=` — pass the URL as the sole argument and both the file key and node id are
  extracted from it.
- **`image <fileKey> <nodeId> [--scale 2] [--out path]`** — `GET /v1/images/:key` at
  `format=png`, downloads the rendered PNG. Default `--out`:
  `~/JHD/figma-plugins/main/capture-figma/captures/renders/<key>-<id>.png` (dir created if missing).
- **`vars <fileKey>`** — `GET /v1/files/:key/variables/local`. Enterprise-plan gated: on
  403 it prints the documented explanation and exits 2 rather than fabricating a result —
  fall back to the MCP `get_variable_defs` job below.
- Errors are specific: 403/404/429 each get a distinct message, and 429 respects a
  `Retry-After` response header (single retry) before falling back to a fixed 2s wait.

Prefer this over the desktop MCP job whenever the node id is already known (a prior capture, a pasted figma.com link, a delta report). Use MCP for a live selection: a human-in-loop walk where nothing is pinned to a node id yet.

## No-export jobs (ruling `2026-10-17-keep-design-handoff`)

When no export pair exists for the target, three reads an export would have carried are taken
live. Each output names what its job lost.

| Read | Call | Lost — name it in the output |
| --- | --- | --- |
| Annotations | REST node `annotations[].label`; MCP `get_design_context` `data-annotations` (one node per call) | `category` (Interaction / Development) and `labelMarkdown`: REST returns the label only |
| Prototype interactions | REST node `interactions` (trigger, action, transition, easing incl. cubic-bezier); MCP `get_motion_context` for keyframes | — |
| Component props | REST `componentPropertyDefinitions` on the set, `componentProperties` on each instance — never `get_context_for_code_connect` (Code Connect is OUT) | — |
| Spec text | `use_figma` with `figma.spec.getContent` to read, `figma.spec.editContent` to write (each call all-or-none; re-read after a write) | everything: REST and the other MCP reads do not return spec text |
| Bindings | REST `boundVariables` | ids only: names come from the sync bank, `variables/local` is Enterprise (403) |

Spec comments come back from REST as plain text at one anchor, without their links or images. Map them by the `[comment:<uuid>]` markers `figma.spec.getContent` returns, never by wording, and ask the operator for any link or image a comment refers to.

Export-only, not readable live: `codeSyntax` per mode, `cssClass`, pair hashes, changelog. A
job that needs them asks for an export.

**Export exists — annotation spot check.** Fetch the export's annotated node ids over REST and
compare each live `annotations[].label` with the export layer's `annotations[].label`. A label that
differs, or is present on one side only, is reported before the build as an export-drift finding.

**Cloud route.** `curl -s "https://api.figma.com/v1/files/<key>/nodes?ids=<id>"` with no auth
header — also `/versions`, `/dev_resources`, `/images/<key>`. Brief a Figma-reading subagent
with this route; the thread alone holds the MCP and `use_figma` writes.
