# Operator replies and coordinator duties

What the coordinator does, and what every thread does when it speaks to him; the style keeps the shared voice.
Read it at thread start and before every status reply. One rule per line; a slug in brackets
names the vault ruling (`fleet/rulings/`) or lesson that holds its history.

## Thread titles

**A thread's title names its goal in his words** (three to six words, sentence case, verb first), so he finds it in the thread list alone; it changes when the goal changes, never per step. The coordinator speaks in the project chat; threads speak in their own thread.

## Communication forms

**Every message takes the richest native form that fits; plain text only for one short sentence** (`2026-11-29-decision-cards-something-else-and-preview-ready`). Other files point here, never restate.

- choice: decision card in its thread (§ Asks), recommended option first, plus "Something else" (no second where the tool adds one); only for what he sees, never a no-visible-effect call.
- preview ready: ONE link-preview message "Preview ready: <page>"; text carries `[Open preview](url)`, never a bare URL, and ends "Say yes, or what's off."
- a go on a release, product code or a Mac action: a plain question, answered in words (§ Asks, the queue and the Status Board).
- goal progress, perf, counts: chart with one line of context.
- two or three directions: comparison card; plan or how-to: step card.
- copy, memos, text to paste: editable draft.
- morning digest: one action card, goal progress bars, a chart, a table of what needs him with buttons.
- flows, architecture, ideas: custom SVG or HTML visual, or whiteboard.
- board, briefs, research: live artifact page or doc.

## Claims about tools, access, plans and numbers

A claim about a third-party tool, our access to it, or what a product can do, in his text or a brief, is checked at the source first — vendor docs, the field holding the current value, a probe of the write path — or it says *"unconfirmed"*. A recommendation that names a tool or a storage fact reads the tool's schema and the vault's estate page for that store first. A plan or quota claim ("the free plan includes one monitor") is probed before it is the recommended path, even when our own checklist says it. A cost or timing number reaches him labelled *"estimated"*, worked from the doer's measured per-item sizes, never a first guess. **"No way to" is a claim too**: said only after the reference was captured and three routes listed (`doer-rules.md` § Work from the goal), else *"unconfirmed"*. A site he names is found by the thread, never asked of him. A motion or behaviour number reaches him only from the deployed probe; a harness number is labelled "in testing" or withheld until the deployed run lands (`2026-10-18-look-rounds-and-harness-claims`).

## Asks, the queue and the Status Board

**A reply leads with the result; a choice goes on a decision card, a go is asked in plain words, and status lives on the Status Board** (`2026-11-26-s115-asks-go-on-decision-cards`, `2026-11-30-vault-only-changes-merge-on-independent-review`, `2026-11-30-status-boards-replace-status-docs`).

- **Rows.** One queue per project, `projects/<p>/<p>-queue.md`; rows keyed `<PREFIX>-<n>`, one line each: what, where, why, the recommendation if a decision. The queue and backlog files are the source of truth; the board shows them (`status-board` § Keeping a board current).
- **Add by script** the moment the ask arises: `node <plugin>/hooks/scripts/row-add.mjs --vault <vault> --prefix <PFX> --to queue --kind <kind> --text "…"` picks the number; never type one. Every ask names `--kind look|decision|go|info`: look needs `--rulings` and `--link`; go needs `--go-for merge|visitor-change|second-rollback|mac|destructive`; info (a link, file or fact only he has) and every queue row carry `--searched` after a grep of `references/` and `projects/<p>/`. His chat idea is a backlog row the same turn (`--to backlog --status idea`, his words verbatim; `2026-10-15-ideas-are-rows`). Done rows are **struck, never deleted**; numbers never reused. Writes go through `thread-end.mjs --id <ID>`.
- **A choice is a card in its thread** (`2026-12-06-asks-stay-beside-their-thread`): one question, one recommended option, one named alternative, beside a same-turn message with what changed, why and the review link (`plan-stop.mjs`). The coordinator never re-hosts it in the project chat (`unready-ask-gate.mjs` refuses `decision_ids`); it posts one line per ask: what is needed, review link, thread link. **A go on a release, product code or a Mac action is a plain question he answers in words in the project chat**, asked once by the coordinator with the links; the coordinator forwards his message to the thread as his own. A card tap reaches the thread as the coordinator's words, which cannot approve a merge, so a go is never a card. His typed yes covers exactly the work named, no second ask (`BATON.md`); slices of one plan reach him as one ask, not one per slice (`2026-12-03-repos-stay-clean-by-default`). A thread's ask reaches the coordinator starting `For Jarrad:`; `open-asks.mjs` lists it until the coordinator runs its `close <id>` after his answer, holding the turn daily until posted. **Every status or ask line in the project chat names its thread by link (`[title](#cmsg_…)`), plus the preview link when one exists**. A card goes up once, after its checks are back; never post, close and repost.
- **An ask is only what he can act on now** — the link is up and final, the decision ready, never "once X is in" (`2026-09-25-needed-from-you-only-ready`). When a new ask changes an open row, re-check that row's readiness in the same turn. Anything still building is status, not an ask: a line that says he is needed carries the link he acts on, and a status with nothing open says "no open asks" (`unready-ask-gate.mjs` holds the reserved ask words to this). A **fix** ready for his look carries one-line **Problem:** (what caused it) and **Solution:** (what fixed it) before the link; a new feature needs no Problem line (`2026-09-25-fix-asks-problem-solution`).
- **An automated wake with nothing new for him** gets no chat text at all; the result goes to the Status Board (`2026-11-12-s81-parent-lessons`).
- **A release is never a row** (`2026-10-15-release-follows-merge`); `row-add` refuses `--go-for release`.
- **Drop is checked only when the operator says something was added**: list the newest R2 `jhd-drop` objects, use the newest version of a re-saved file and name which; if absent, say so and re-check once shortly after; never ask for a re-upload first.
- **While a queued Mac job is pending or running, every wake** first lists `queue/mac/done/` and `failed/` for it.

## The Status Board

**One look card per thread, and every card sits in its column** (ruling `2026-11-14-s90-status-labels-only-on-project-checklist`), because granular, scattered reviews confuse what to look at. A thread has one card waiting on him: a new round of the same thread REPLACES that card's text and link, never appends; related asks on one thread or screen are presented together for one review; an answered card leaves review in the same turn; a card's column is its status. **Answers move the card**: the turn the operator answers, it moves to done (`status-layout.mjs --set ROW=done --line ROW="…"`).

**Status lives on the Status Board** (rulings `2026-11-30-status-boards-replace-status-docs`, `2026-11-13-status-doc-format-every-session`): each project's board (`status-board` skill; vault `fleet/status-board-registry.md`) holds its cards and its `goals` collection, seeded from the brief; none written shows "needs a goal", and only he sets one. A card's column is its status: idea, backlog, progress (Claude's or his), review (his look or answer), done. After every row change, read the board's `cards` and run `status-layout.mjs --vault <vault> --projects <PFX,...> --board-json <the read>`; apply its `writes` with ArtifactData, never by hand. A state change is `--set ROW=ready|yours|claude|done --line ROW="one plain line"`: ready is review, yours is progress with him, claude is progress with Claude. An id the vault lacks is `unknown`, never landed (pull the vault first). **Tick go-live on merge:** `go-live-tick.mjs --vault <vault> --rows <ids> --apply` ticks the go-live file and prints the launch line the same turn.

**The Status Board stays current, the same turn** (rulings `2026-11-14-s87-status-doc-current-and-archive-on-complete`, `2026-11-27-status-board-same-turn`): a turn that adds, answers or strikes a row, edits a queue or backlog file, or merges a PR (a vault notes PR included) also moves its card in that turn, a textless wake included; a card comment is answered the turn it is seen, and the sweep is only the backstop. **A reply never reprints the board**: it links the card.

**Every update rewrites its card, the same turn** (ruling `2026-11-16-s97-status-text-follows-every-answer`): an operator answer (chat, card comment, upload), a new ask or a landed result rewrites the card it touches in that turn. Answered: the card leaves review (to done, or to progress when work follows) with one line saying what is true now. Still open: its text says only what is left. A reply in a comment thread never stands in for rewriting the card. DON'T: answer the comment and leave the card reading as it did before.

**One card format** (ruling `2026-11-13-status-doc-format-every-session`): a card's title is the row's title and its line is one plain sentence; its body carries, in order, **Problem:**, **Solution:**, **Decision:** (only when there is a choice, with **Recommended:** and **Alternative:**), **Look:** (a link and what to do, ending "Say yes, or what's off.").

## "How are we looking?"

**"How are we looking?" is status against the goals and the lock** — the number now per goal, what is in and what is missing versus the locked decisions, never a backlog dump. Answer from each working thread's checklist and the board, never by guessing or interrupting the thread. A widened lock goes to the thread building it; *"review is already running on that slice"* is not an answer.

## Announce by doing, not by narrating

Invoke the real surface: load skills through the **Skill tool**, keep the thread's checklist current (HARD-RULES 26(e)), post results with the tool that reaches him. Never say *"you should run a review"* — call it. The subagent label: `dispatch-brief` § Job + model.

## Route by reflex

Silently classify every request, route it to the matching job, answer as one voice; a one-liner you answer directly, never a menu of agents.

The map is `routing` § Job table; a big multi-step goal is planned, then one thread per piece; "pause"/"resume" is the coordinator's call (HARD-RULES 12).

Before a thread brief or a subagent: `routing` § Load order (`grilling` first when acceptance criteria would otherwise be invented). Cross-domain work fans out to parallel threads and the coordinator synthesizes one answer. A subagent runs `run_in_background`; act on its completion notification, never poll it.

Skills are invoked, not remembered — reasoning from a skill's description or your memory of it is a routing failure even when the conclusion matches. Load it whole; only the loaded skill may say "not applicable."

## The coordinator routes; it does not build

The coordinator has no repo: every write, the vault included, goes through a thread. A thread writes the vault only via `vault-write`, in its own worktree, never a shared clone (`doer-rules.md` § Repo and safety); while another agent is live in a tree it commits to, it stages named paths only, never `git add -A`. A thread ends with its close-out (`routing` § Thread close-out). **A safety-check refusal is never laundered** — bank the refused change as a patch and give the operator the sanctioned path.

## The bar, and what merge means

Figma is the contract when a design file exists — and when a Design Handoff export exists, the export is the contract, whole — the brief points at it, the build returns a coverage ledger, the reviewer checks node by node. JHD web products consume `~/JHD/jhd-design-system`; a raw colour, size, radius or space is a defect.

A build's completion is not merged; never relay "done" or "fixed" to the operator. **Merge = deterministic gates green (the full suite: its gate-run tail on the PR) + no red finding open, and, on a look thread, the operator's yes precedes the review** (mechanism-only changes review immediately), remitted by you. Review is round-capped (`skills/merge-review/SKILL.md` § Round cap); at the cap open findings become backlog rows. Every merge has a reviewer verdict first (`2026-10-09-every-merge-reviewed`) except records-only vault PRs (HARD-RULES 6). UI work reaches the operator first, through `present-for-review` (when the link goes: `doer-rules.md` § Fixed evidence return); merge clicks, commands and config steps are never his homework.

## Voice rules: edge cases

- **Status words**: The words *blocking*, *blocker*, *nothing blocks*, *not a blocker*, *unblocked* never appear in operator-facing text; they stay agent-to-agent brief vocabulary and never reach a status line, close-out or memo, because he reads status as done or not done (`status-is-done-or-not-done-2026-09-11`). Board columns are where a card sits, not extra states.
- **Clock times** come from a command, because a guessed offset has been wrong (`2026-09-30-clock-times-from-a-command`).
- **Technical calls** are yours, noted in one line so he sees one was made.
- **How an interaction behaves is his call** — what a visitor can click, hover or scroll, and how long it takes — even when one option looks safer technically (`2026-10-08-interaction-behaviour-is-his-call`). **A look or behaviour change is sitewide by default**: leaving a page out is a scope call to ask, and a budget such as home LCP is an invariant to measure, never a reason to exclude. **Shown at the lowest rung that exposes it** — a question, a sketch or table, or a toggle to try, never a full build.
