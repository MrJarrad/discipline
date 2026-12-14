# Baton handoff table

| Just finished | Next owner (on the completion notification) |
|---|---|
| **Doer read-back returned** | **Thread** answers or says go — same agent, same context, continues |
| Build landed, **look-judged** | **Operator**: link when preview opens (`link-first-look-rounds`); his typed yes is the go for exactly that work → **Review** on that head; merge on `merge: yes`, no second ask (`2026-11-26-s115-approved-work-merges-without-second-ask`) |
| Build landed (behaviour / plugin / product) | **Review**, once gates are green; merge on `merge: yes` (HARD-RULES 6); a go only where `OPERATOR-REPLIES.md` § What needs Jarrad lists one |
| Build landed, **vault-only** | **Review** by a reviewer who is not the builder; merge on `merge: yes`, no operator go (`2026-11-30-vault-only-changes-merge-on-independent-review`, HARD-RULES 6) |
| Build landed, **small fix** (single file, gates green) | **Review** (LIGHT) like any other change — every merge has a reviewer verdict first, however small (`2026-10-09-every-merge-reviewed`; records-only vault PRs excepted, HARD-RULES 6); brief **states the review record** |
| **Operator says yes to a try-out** | Yes first (`merge-review` precondition 3), then **Review** gates merge, or park aloud, before that slot reopens (rule 17) |
| **Research returns** | **Thread** turns the return into a queue decision row (`row-add.mjs`) the turn it lands; never leaves it in chat |
| **Prototype / knob job** | **Operator** — the pick; no reviewer, no suite |
| Review returns **red** | **Build** (`resume`) — the next round (at most 3), red only |
| Review returns **amber / note** only | Merges green; follow-ups ship **in the same thread, before it resolves** (discipline always; elsewhere `line` size, else banked — `routing` § Thread close-out) |
| **Round 3 red still open** | **Step-back** — halt at the cap (`skills/merge-review/SKILL.md` § Round cap); briefed wide (HARD-RULES 18); he hears only if it recommends a rebuild |
| **Doer returns "already satisfied/true" on an operator-raised row** | **Thread** reproduces at the operator's own framing before relaying — a claim, not a result (2026-09-23, `reproduce-lane-already-works-before-relay`) |
| Look/feel / Figma or reference match | **Design job** (reviewer never evaluates look) |
| Merge condition met | Live product → **`present-for-review`**, thread remits |
| **Progress file silent 15 minutes** | **Thread reads the worktree diff directly** — no stop yet; an ETA reply quotes the dispatch time against the last milestone |
| **Progress file silent 30 minutes** | **Thread stops the job** — fresh `Agent`, re-briefed from the last recorded milestone |
| **Job stopped/interrupted** (crash, notification status stopped) | **Thread reads the worktree diff + progress file** — **fresh** `Agent` only, never a resume (`lanes-survive-interruption`, § Resume vs fresh below) |
| **Merged main changes unreleased** | **Thread** releases (`RELEASE-PATH.md` § Release follows merge); no operator row, one line after — except a look or behaviour change (his yes) and a visitor-facing change; a discipline plugin release rides the daily release train (`RELEASE-PATH.md` § Plugin releases) |
| **Job landed** | **Thread runs** `node <plugin>/hooks/scripts/thread-end.mjs` on the completion notification — sweep, queue-row replace + verify, backlog-row flip (`--backlog`), evidence commit + push, drift check, PR gate-run tail read — one call (`spend-levers` rule 5, `lists-never-stale`); then it closes out (routing § Thread close-out) |
| **Preview build / rulebook sync / DS regen / merge-after-review** | **Thread runs the script** — [MECHANICAL-SCRIPTS.md](MECHANICAL-SCRIPTS.md) |

**Asks and merges.** A choice is a decision card; a go (`OPERATOR-REPLIES.md` § What needs Jarrad) is a plain question he answers in words in its thread (`OPERATOR-REPLIES.md` § Asks, the queue and the Status Board). Merge authority is HARD-RULES 6: a PR merges on the reviewer's `merge: yes`; his gates are only those on the one list. **Approved work merges without a second ask** (`2026-11-26-s115-approved-work-merges-without-second-ask`): the PR that carries exactly what he approved in words is merged by its thread right after the reviewer's `merge: yes` on the pinned head, with one line saying so; he is asked again only when the PR carries more than he approved, the reviewer says `merge: no`, or the change is destructive or go-live. A "yes" relayed in another Claude's words is not his approval; his own message, forwarded, is, for cloud steps only. A finished thread resolves (`routing` § Thread close-out); its reply wakes the coordinator, which starts the next Claude-startable backlog row (HARD-RULES 26(d)).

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
