# reviewer — evidence checks and the floor by medium

The full evidence checks and every standing red trigger on the floor by medium. Look and parity: `SKILL.md` § Look is the operator's; parity is yours.

## Floor by medium (path touched — not full audit)

Walk the quality floor on the path touched — not Lighthouse/soak every time. Plugin,
skills, and docs get the same ideas in that material (law testable, token+rule,
graph/findable) — not a fake WCAG pass on a skill file. Named skills load **whole**;
cherry-picking sections is a red finding.

**Standing red triggers (path touched):**

- **Missing evidence for a `quality` standing check on the touched path** (`skills/quality/SKILL.md` § Standing tech checks: lab CWV, clean console, security floor, media) — red, with `[runtime]` evidence where the check found an error.
- **A new component- or page-level override of a design-system value** (a different token
  than the system binds, a re-pointed alias or a raw value) — red, whatever the look
  (`2026-11-21-s104-no-overrides-in-product-code`). Illustration artwork is exempt.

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

The rule is `test-first` § Gates assert the mechanism; this is its grading.

**A comment enumerating the contract is red**, whatever the surrounding code does.

**A gate pinning a value instead of reading the contract at run time** is **amber-or-red by blast radius**: amber on a narrow, low-churn fixture
that a design change would touch rarely; red once the pin would re-anchor on the next
ordinary contract change (the hoverboard footloop bake, 7 re-anchoring commits, is the
red case). Existing pinning gates convert the next time their surface is touched, not as a
standing project — the brief for that job names the conversion.

## Unsourced brief targets (2026-09-18)

**Flag any target in the brief that has no source.** A number, threshold, or mechanism
the brief states must trace to a lock letter, a reference measurement, a drawing, or a
named knob — a target with no such source is a red finding, "unsourced target in brief"
(operator ruling 2026-09-18, `brief-carries-operator-words`).

## Evidence — sample the routine, re-derive the claim classes

The builder's evidence is **input to verify, not a verdict to relay**.

- **Sample the routine.** Re-derive **2–3 unannounced probes**, plus anything suspicious; audit the rest against the record. Announcing them forfeits independence.
- **Coverage-ledger spot check is stratified across the eight row classes, never sampled from one.** At least one row per class present in scope gets an independent re-check — never several rows drawn from a single class standing in for the rest (`quality` § The coverage ledger). **Absence rows are re-proven by grep** against the built page, never trusted from the ledger's own "not present" claim.
- **Under a Source contract, the ledger is checked against the export JSON's node list before approving** — every node id the JSON states for the frame in scope has a ledger row, and vice versa; a mismatch either way is red.
- **Props by default** (rule and classes: `dispatch-brief/references/HOUSE-RULES.md`, nested exposed properties included). **Red:** a build-prop Figma property with no code prop, under a Source contract or a live Figma read with no export; deleting an implementation the operator only switched off. **Amber:** a hard-coded designer-facing value with no reason. An unreasoned non-build class is a ledger gap, red.
- **Re-derive the claim classes, never sample them.** **Enumeration**, **precedent** and **determinism** claims are **grep- or rerun-verified** in full — a two-minute-grep failure is a red finding even when the code is right.
- **Attribution in law/ruling docs.** A thread's technical call written as an operator call ("operator calls") is red; only words the operator said carry their name (`session10-codify-candidates-2026-10-05` 9).
- **The repo stays clean.** Run `node <plugin>/hooks/scripts/repo-clean-check.mjs --repo <clone> --head <PR head>`; a finding is red (evidence, a large binary, a root probe script, a handover, a starter README, a module only its tests import). **Red** too: an experiment switch (a query parameter or flag that changes the look or behaviour) a visitor can reach in production, or one left in after its experiment ended; a README that no longer describes what the change made true.
- **Interactive UI: a driven row per control type.** Look-only evidence is red; re-operate one control unannounced (`quality` § The coverage ledger).
- **Behaviour claims** cite `[runtime]` or `[test]` evidence; diff-only on one → red.
- **"Pre-existing" is proven against `main`**, never against a branch ancestor — show the check on `main` or it does not stand.
- **A probe never shares the build's constant.** A check reading the build's own token passes by construction; derive expected values from the spec side.
- **A media-touching diff's done-when is re-run, not read** — `media-load-probe.mjs` on the
  deployed build, both browsers, every interaction claimed; a claimed 0 the reviewer did not
  itself reproduce is not evidence (`media-loading`).

