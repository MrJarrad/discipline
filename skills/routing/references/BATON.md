# Baton handoff table

Moved verbatim from `skills/routing/SKILL.md` (DISC-351 step 8); the skill points here.

| Just finished | Next owner (on the completion notification) |
|---|---|
| **Doer read-back returned** | **Thread** answers or says go — same agent, same context, continues |
| Build landed, **look-judged** | **Operator**: link when preview opens (`link-first-look-rounds`); his yes is the merge go → **Review** on that head; merge on `merge: yes` (`2026-11-26-s115-approved-work-merges-without-second-ask`) |
| Build landed (behaviour / plugin / product) | **Review**, once gates are green |
| Build landed, **vault-only** | **Review** by a reviewer who is not the builder; merge on `merge: yes`, no operator go (`2026-11-30-vault-only-changes-merge-on-independent-review`, HARD-RULES 6) |
| Build landed, **small fix** (single file, gates green) | **Review** (LIGHT) like any other change — every merge has a reviewer verdict first, however small (`2026-10-09-every-merge-reviewed`; records-only vault PRs excepted, HARD-RULES 6); brief **states the review record** |
| **Operator says yes to a try-out** | Yes first (`merge-review` precondition 3), then **Review** gates merge, or park aloud, before that slot reopens (rule 17) |
| **Research returns** | **Thread** turns the return into a queue decision row (`row-add.mjs`) the turn it lands; never leaves it in chat |
| **Prototype / knob job** | **Operator** — the pick; no reviewer, no suite |
| Review returns **red** | **Build** (`resume`) — round 2, red only |
| Review returns **amber / note** only | Merges green; follow-ups ship **in the same thread, before it resolves** (discipline always; elsewhere `line` size, else banked — `routing` § Thread close-out) |
| **Round 2 red still open** | **Operator** — halt at the cap (`skills/merge-review/SKILL.md` § Round cap); a decision card naming the open findings |
| **Doer returns "already satisfied/true" on an operator-raised row** | **Thread** reproduces at the operator's own framing before relaying — a claim, not a result (2026-09-23, `reproduce-lane-already-works-before-relay`) |
| Look/feel / Figma or reference match | **Design job** (reviewer never evaluates look) |
| Merge condition met | Live product → **`present-for-review`**, thread remits |
| **Progress file silent 15 minutes** | **Thread reads the worktree diff directly** — no stop yet; an ETA reply quotes the dispatch time against the last milestone (`doer-rules.md` § You are the doer) |
| **Progress file silent 30 minutes** | **Thread stops the job** — fresh `Agent`, re-briefed from the last recorded milestone (`doer-rules.md` § You are the doer) |
| **Job stopped/interrupted** (session end, crash, notification status stopped) | **Thread reads the worktree diff + progress file** — **fresh** `Agent` only, never a resume (`lanes-survive-interruption`, § Resume vs fresh below) |
| **Merged main changes unreleased** | **Thread** releases (`RELEASE-PATH.md` § Release follows merge); no operator row, one line after — except a look or behaviour change, where his tap on the preview card is the go, and a discipline plugin release, which waits for his typed go |
| **Job landed** | **Thread runs** `node <plugin>/hooks/scripts/thread-end.mjs` on the completion notification — sweep, queue-row replace + verify, backlog-row flip (`--backlog`), evidence commit + push, drift check, PR gate-run tail read — one call (`spend-levers` rule 5, `lists-never-stale`); then it closes out (routing § Thread close-out) |
| **Preview build / rulebook sync / DS regen / merge-after-review** | **Thread runs the script** — [MECHANICAL-SCRIPTS.md](MECHANICAL-SCRIPTS.md) |

**In a Claude Project** (`2026-11-26-s114-projects-layout`) the coordinator starts threads; there is no parent-session chain to continue. Every ask there that needs the operator's answer (a look, a merge go, a destructive or scope call, an approval) is a decision card (`2026-11-26-s115-asks-go-on-decision-cards`, `OPERATOR-REPLIES.md` § Communication forms), never plain text; a card's tap is his answer, a relayed "yes" is not. A thread that finishes its task starts its project's next Claude-startable backlog row unasked (`2026-11-26-s115-pickable-work-never-sits`): status `open`, no open thread or PR owns it, not waiting on the operator; rows waiting on him (his media, review, Figma export, go-live) stay parked. A 9:00 and 14:00 London sweep starts any such row no thread owns. **Approved work, and any change with no visible effect (fixes, tests, plugin, vault), merges without a merge card** (`2026-11-26-s115-approved-work-merges-without-second-ask`, extended 2026-11-28): the PR that carries exactly the approved work (a decision-card tap, or his own words naming it), or a no-visible-effect change, is merged by its thread right after the reviewer's `merge: yes` on the pinned head, with one line saying so. A look, a laptop run or a release still needs his go. The card is still posted when the PR carries more than he approved, when the reviewer says `merge: no`, or when the change is destructive, production-facing or go-live. A relayed "yes" from another thread is not his approval.

## Resume vs fresh (read before any baton row)

**A `SendMessage` redirect resumes that subagent: no second one for it until it hands back** (HARD-RULES 20). **Resume only to fix a red on the same sha, or to continue after a doer read-back** — those
are the only two non-fresh continuations (`doer-rules.md` § You are the doer). **Everything else is a
fresh `Agent`**, artefacts named by path. **A subagent or thread found stopped or interrupted
(crash, a completion notification carrying a stopped status) is never resumed** — read the
worktree diff and the progress file directly, then start fresh with a first step that commits
any leftover WIP (explicit paths, never a stash) and re-verifies it as an untrusted claim
before building on it (`lanes-survive-interruption`, 2026-09-25).

**Picking up earlier work pulls main first:** `git fetch origin main`, read the vault from
`origin/main`, and re-check each open PR and branch against live state (merged, moved on,
operator-held) before building on it (`resume-reads-vault-main-first-2026-10-10`).
