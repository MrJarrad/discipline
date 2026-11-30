# reviewer — the parity lane and the floor by medium

`skills/merge-review/SKILL.md` keeps the sampling rule, the three re-derived claim classes, and the
one line fencing look from parity. This file is the full text of the parity lane and every
standing red trigger on the floor by medium. Nothing here was rewritten — it is the 1.78.0
`skills/merge-review/SKILL.md` body, moved.

## Look is the operator's; parity is yours

**You never evaluate look.** Visual taste — appearance, feel, "does it look right" — is the
operator's review, not yours (`lean-review-operator-visual`). Design recommendations in a merge
brief are **wrong lane**, not a finding; route explicit experience work to **design-review** via
**ux-designer**. For UI changes the operator's preview link has already gone out ahead of you and
never waits on this review (`present-for-review`).

**Parity is a file check, and file checks are yours.** Copy strings, node presence, token names
and annotations are read off the source and compared character by character — that is not taste,
and a mismatch is **red-able**. A copy string that differs from the export is a red finding, not
a note for the operator's eye.

**Before grading any visual complaint, reproduce the operator's framing** and add a row that is
red at that framing before the fix; rows that pass elsewhere graded the wrong surface.

You still score implementation floors on the touched path: **can-use-it**
(keyboard/semantics/contrast), tokens and composition vs the design system, markup.

## Floor by medium (path touched — not full audit)

Walk the quality floor on the path touched — not Lighthouse/soak every time. Plugin,
skills, and docs get the same ideas in that material (law testable, token+rule,
graph/findable) — not a fake WCAG pass on a skill file. Named skills load **whole**;
cherry-picking sections is a red finding.

**Standing red triggers (path touched):**

- **UI change without lab CWV numbers** vs Law 9 (LCP ≤2.5s, INP ≤200ms, CLS ≤0.1 at p75) —
  "feels fast" is not evidence.
- **UI change without clean console on touched route(s)** — check for **uncaught errors**
  and **`console.error`** (not warnings/info unless the brief names them). Any error on the
  touched path → red with `[runtime]` evidence (message + route). Allowed evidence: the
  Claude browser tools, Playwright console capture, or Next `next-devtools-mcp`
  `get_errors`. Skip when the diff is discipline-only, docs-only, vault-only, or has no
  UI/runtime surface (same skip class as CWV).
- **A new component- or page-level override of a design-system value** (a different token
  than the system binds, a re-pointed alias or a raw value) — red, whatever the look
  (`2026-11-21-s104-no-overrides-in-product-code`). Illustration artwork is exempt.
- **Trust-boundary change without security pass/fail** on the touched path — apply
  `code-minimalism` safety floor (validation, secrets, injection), not a generic OWASP lecture.

## Build-identity proof — a scratch tree, a real install

A build-identity proof is any check claiming built output is identical (or differs) between
two arms. Run each arm in its **own scratch tree with a real package install** — never a
symlinked `node_modules`; a symlink can silently fail to resolve a package's own `@source`
scan paths, so the baseline arm compiles fewer utilities than a real install would and the
proof reports a phantom delta (`proof-harness-real-install-2026-09-12`). Each arm must also
reproduce the compared **on-disk shape**: a file absent at the baseline stays absent in that
arm, not merely unreferenced — a proof that leaves both arms' files on disk can never detect
a scanner-driven change either. Compare the shipped bundle **by byte first** (`cmp`/md5);
a canonicalised or sorted diff is a second opinion, never the only one. Commit the harness
script with the change — a proof that cannot be re-run from the tree is a claim, not a proof.


## Fix gates and before-renders (2026-09-12, hoverboard round 8)

**A fix gate's floor sits between the pre-fix and the fixed reading, with named headroom.**
A floor set below the pre-fix reading stays green when the fix is reverted, so it guards
nothing. Every new row proves red on the exact before-state via a **fail-first injection of
the lever it guards** — never via a shared revert that several rows lean on.

**A "before" render comes from the before sha.** Shoot it from a checkout of the before
commit in a throwaway worktree, never from a flag toggle or a re-run of the after build;
md5 the before/after pair before citing either as provenance.

## Gates assert the mechanism, not values (2026-09-19)

**A comment enumerating the contract is red.** "The xl variant says col-span-6" restates
export values in prose and goes stale the moment the export moves — red, whatever the
surrounding code does.

**A gate pinning a value instead of reading the contract at run time** (a copied number,
stamp or hash from the export, the design-system's generated tokens, or a ruling's
constant file) is **amber-or-red by blast radius**: amber on a narrow, low-churn fixture
that a design change would touch rarely; red once the pin would re-anchor on the next
ordinary contract change (the hoverboard footloop bake, 7 re-anchoring commits, is the
red case). Existing pinning gates convert the next time their surface is touched, not as a
standing project — the brief for that lane names the conversion.

## Unsourced brief targets (2026-09-18)

**Flag any target in the brief that has no source.** A number, threshold, or mechanism
the brief states must trace to a lock letter, a reference measurement, a drawing, or a
named knob — a target with no such source is a red finding, "unsourced target in brief"
(operator ruling 2026-09-18, `brief-carries-operator-words`).

## Evidence — sample the routine, re-derive the claim classes (moved from the review's body)

The engineer's evidence is **input to verify, not a verdict to relay**.

- **Sample the routine.** Re-derive **2–3 unannounced probes**, plus anything suspicious; audit the rest against the record. Announcing them forfeits independence.
- **Coverage-ledger spot check is stratified across the eight row classes, never sampled from one.** At least one row per class present in scope gets an independent re-check — never several rows drawn from a single class standing in for the rest (`qa-acceptance` § The coverage ledger). **Absence rows are re-proven by grep** against the built page, never trusted from the ledger's own "not present" claim.
- **Under a Source contract, the ledger is checked against the export JSON's node list before approving** — every node id the JSON states for the frame in scope has a ledger row, and vice versa; a mismatch either way is red.
- **Props by default** (rule and classes: `dispatch-brief/references/HOUSE-RULES.md`, nested exposed properties included). **Red:** a build-prop Figma property with no code prop, under a Source contract or a live Figma read with no export; deleting an implementation the operator only switched off. **Amber:** a hard-coded designer-facing value with no reason. An unreasoned non-build class is a ledger gap, red.
- **Re-derive the claim classes, never sample them.** **Enumeration**, **precedent** and **determinism** claims are **grep- or rerun-verified** in full — a two-minute-grep failure is a red finding even when the code is right.
- **Attribution in law/ruling docs.** A parent's technical call written as an operator call ("operator calls") is red; only words the operator said carry their name (`session10-codify-candidates-2026-10-05` 9).
- **Interactive UI: a driven row per control type.** Look-only evidence is red; re-operate one control unannounced (`qa-acceptance`).
- **Behaviour claims** cite `[runtime]` or `[test]` evidence; diff-only on one → red.
- **"Pre-existing" is proven against `main`**, never against a branch ancestor — show the check on `main` or it does not stand.
- **A fix gate's floor sits between the pre-fix and the fixed reading**; **a "before" render comes from the before sha** ([reviewer-evidence-and-floor.md](references/reviewer-evidence-and-floor.md)).
- **A probe never shares the build's constant.** A check reading the build's own token passes by construction; derive expected values from the spec side.
- **A build-identity proof runs each arm in its own scratch tree with a real package install**.
- **A media-touching diff's done-when is re-run, not read** — `media-load-probe.mjs` on the
  deployed build, both browsers, every interaction claimed; a claimed 0 the reviewer did not
  itself reproduce is not evidence (`media-loading`).

