---
name: present-for-review
description: >-
  Use when a build is ready for the operator: the preview link is up, send him the
  link, show him the build, present it, or UI work is build-done. One ready
  message with the preview link (and its thread link in the project chat), or relaunch the native app.
---

# Present for review

Operator visual sign-off is the **running product** with the new build loaded —
not a screenshot, not a diff, not "it's in Applications."

The thread loads this; jobs never skip present by telling the operator to find the build.
Read [references/DOS-AND-DONTS.md](references/DOS-AND-DONTS.md) when applying it. A slug in brackets names the vault ruling or lesson that holds the rule's history.

## When the link goes out

- **UI work: the operator is first eyes.** The preview link goes out the moment the build is up at build-done, before any reviewer is dispatched; review runs after the yes and **never gates the link**: he judges feel and direction on an uncertified preview (`2026-10-09-link-first-look-rounds`, `review-trails-the-operator-2026-09-20`). A "not right" restarts the build, not a review round.
- **Mechanism-only changes (generator, plugin, probes, gates, refactors with nothing to look at) are reviewed immediately at build-done, as before.** The reviewer never evaluates look. **Non-UI work the operator signs (copy, docs)** presents when the merge condition is met.

## Before the link goes out

- **The preview is built, published and opening: hydrated, no error** (`link-first-look-rounds`). The one before-the-link list is [PREVIEW-PROBE.md](references/PREVIEW-PROBE.md) § Link checks: the probe, the live walk (every UI link: preview against the last approved build, both viewports, every state; the send hook holds a stamped link until it is clean), then the five link checks. Pixel proof, build-vs-export audits, the ledger's measured rows and scenario sweeps run **after the operator's yes**, sized to what merge needs.
- **The driven-row check follows the yes**: one driven row per control type, because a screenshot proves look, not function; the link never waits on it, merge does (`ui-controls-never-clicked-2026-10-05`, `quality` references/COVERAGE-LEDGER.md § The eight row classes).
- **After the yes, none of that is a review round**, and none is shown to the operator. Pixel proof and its scope per size class: `doer-rules.md` § Fixed evidence return and § Size class.
- **A motion claim is proven from a real recording read frame by frame**, never from computed-style polls; a 3D page's recording needs the real GPU, so log the WebGL renderer and treat a software renderer as voiding any 3D timing claim (`hoverboard-viewer-loader-lessons-2026-09-27`, `hoverboard-loader-curve-lessons-2026-09-28`).

## Steps

### 1. Confirm the change is presentable

**Completion criterion:** UI work — the build is up and opening; do **not** wait for review or proof. Non-UI work — the merge condition is met. Never present a partial as the agreed update when the locked table was wider; say what is in and what is missing (`review-the-lock-not-the-slice`).

**Look at every disclosed gap before the operator hears it.** View a gap the doer names at zoom on the running build, then present it in his terms, so a round is not spent on a description (`2026-11-26-s115-approved-work-merges-without-second-ask`).

**Evidence never lands in the product repo.** Move renders, probes and reports into the vault under `estate/captures/<product>-evidence/`, each with a manifest row.

### 2. Identify the live product

**Completion criterion:** Product and its preview route named from the project brief's **Preview.** line (`preview:` frontmatter; `2026-12-18-asks-carry-their-preview`). `none` → skip present; go to merge. `missing` → its `preview-row` builds the route first.

### 3. Native Mac — full quit, relaunch signed bundle

**Completion criterion:** Process gone; the **signed** bundle open with the new build (Capture: `/Applications/Capture.app` only, never `mac/.build/.../Capture`; others: the path in cockpit or handover). Capture mid-recording → do not quit; present waits until recording ends.

### 4. Web — one preview-ready message

**Completion criterion:** one preview-ready message in the form `skills/routing/references/OPERATOR-REPLIES.md` § Communication forms gives, opening with the **one** preview link and a **Check** list (where to look, what to try, what right looks like), with what changed as one line below, plus the thread link `[title](#cmsg_…)` when posted in the project chat; no Browser tab or window spawned as the present step.

- **DO:** *Preview ready: Home. [Open preview](https://jarrad.design) Check: 1. The pills' edges have no outline, as before. 2. Hover a pill: the fill is unchanged. Say yes, or what's off. Background: the hairline now uses the design system's 1-pixel line.*
- **DON'T:** open a tab he has to close, or ask for a hard refresh.
- **The PR declares it**: `Preview: <link>` in its body (native or Figma: its build number; `none, <why>` only when nothing anyone sees or does changes); a message naming the open PR carries that link, and it merges only with the line (`preview-link-gate`, `merge-review-gate`).
- **One link per ask, never a corrected link underneath** — rebuild the row with the right link, because the stale one gets opened.
- **Probe the served preview for the new code before relaying**: `preview-check.mjs` on a stamped product (fresh, main inside, and nothing changed beyond the PR's `Preview scope:`), which the send hook enforces; recipe, host claims and unstamped products: [PREVIEW-PROBE.md](references/PREVIEW-PROBE.md).
- **The thread loads the link itself first** (§ Before the link goes out); an "unverified" the doer could have checked is sent back, not relayed.
- **A cloud thread publishes a preview by pushing, never uploading.** The proxy replaces wrangler's upload token, so an upload 401s and `cloud-upload-gate` refuses it. Push the way the brief's **Preview.** line names. A preview takes no go; one needing a push outside the thread's own branch is a backlog row, never a card.

### 5. Native from a cloud thread

**Completion criterion:** step 3's quit and relaunch ran as a Remote Control session started from the thread (`skills/routing/references/MAC-JOBS.md`); web uses step 4 from any thread. Never substitute "open Applications" or a screenshot.

### 6. Operator message

**Who may merge what is `routing` rule 6.** His typed yes on a look is the go for exactly that work, cited in the merge message; the operator never gets a standalone technical question. Scope and Destructive changes stay his (`skills/merge-review/references/reviewer-two-axis.md`). Never route around the guard (no auto-merge toggles, no settings writes).

**Completion criterion:** the message leads with what to check, in step 4's form for web and one short ready line for native. No file paths, diffs, measurements above the link, PR links, or "go look."

**A fix carries Problem/Solution; a feature doesn't.** A fix message carries one-line **Problem:** (cause, plain words) and **Solution:** (what fixed it) in the background line below the Check list, so he isn't re-deriving cause (`2026-09-25-fix-asks-problem-solution`).

Example (fix, native): *Ready to look. Check the bar edges: no outline around the pills. Problem: the thin line used the wrong thickness. Solution: it now uses the design system's 1-pixel line.*
Example (fix, web): *Preview ready: Home. [Open preview](https://jarrad.design) Check: 1. The pills have no outline at the bar edges. 2. Hover a pill: same fill as before. Say yes, or what's off. Problem: the thin line used the wrong thickness. Solution: it now uses the design system's 1-pixel line.*
Example (feature, web): *Preview ready: Pricing. [Open preview](https://jarrad.design) Check: 1. Click a plan-tier heading: the table sorts by tier. 2. Click again: it reverses. Say yes, or what's off.*

The work's card on the Status Board moves to review the same turn.

## Deploy commands stand alone

A preview build is never a promote; any production promote is its own standalone Bash call (`release-deploy` § Deploy commands stand alone).
