# Brief craft — what a doer cannot know unless the brief says it

Each line is a failure a brief caused or could have prevented (portfolio, hoverboard and
cloud sessions, 2026-09-28 → 10-01). The brief states the fact; it does not restate the rule.

1. **A literal `Skills:` line, on its own line.** The dispatch gate reads only a line starting `Skills:`
   and warns unless it names a skill by its folder name (or `plugin:skill`), or is exactly `Skills: none`. The template shows it:
   `Skills: quality, verify-finding`.
2. **Subagents never see the operator's messages.** A brief for an operator-requested structural
   change (a `git mv`, a route rename) quotes the operator verbatim, with any standing authority
   ruling, or the safety guard blocks the doer on the thread's paraphrase ("Modify Shared
   Resources").
3. **Say how the read-back stop is answered**: "return the read-back as your final message and
   end your turn; you will be resumed". Doers skipped the stop believing no reply channel existed.
4. **A variant that may be dropped stops before the irreversible step**: "return, then upload on
   go". A STOP that lands after the upload and push is too late.
5. **Preview auth names the token file** (`~/.config/jhd/cf-access-token`) and the read-in-process
   rule. "Load the file the skill names" got the doer refused for credential exploration.
6. **Doers cannot open PRs.** Dispatched build jobs carry no `mcp__github__*` tools and `gh` is 403 in
   cloud: the brief says "push via git; the thread opens the PR".
7. **Name the reference the operator praised, and read it first (rung 2).** "Gil's /profile handles
   this well" answered in one read what three builds did not. Quote the operator's gesture and
   framing for any bug ("refresh repeatedly", on desktop) — the doer reproduces that, not a nearby one.
8. **A fix-round brief leads with the edit verbs and `file:line` targets**, mechanical edits before
   verification, states the anti-pattern ("the reviewer BLOCKs if `<file>` is unchanged"), requires
   distinctness proofs (md5s) for multi-artifact evidence, and escalates the tier on a repeated
   no-op round. A "do not touch X" fence from round 2 is not "do not touch code": one cloud doer
   shipped only the docs.
9. **A prototype job ends with a "FINAL — productionize handoff"** (beats, knob defaults, files,
   gaps); a fresh engineer shipped #194 at pixel parity on the first pass from it.
10. **A thread brief names the repo's recipe by pointer** (the vault `CLAUDE.md` § Cloud setup; the repo's `CLAUDE.md`
    "Cloud sessions"), never pastes it; a Mac-queue brief opens "You ARE the job; the `running/`
    entry is your own claim".
11. **Local agents launched from Bash are labelled like Agent dispatches**: `description` reads
    `local — job (model): task` (operator, 2026-10-01: *"Ideally, the local agent bash uses the
    same naming conventions as other agents, e.g (local) sonnet etc."*). The background-task list
    shows only that description; `agent-dispatch-gate.mjs` refuses `claude -p`/`--cloud`,
    `workflow.mjs` and Mac-queue launches without it. Plain dev servers and watchers are not gated.
12. **Audit and props briefs link the banked defaults ruling, and the thread greps `fleet/rulings`
    before any operator-ask row** (`figma-defaults-reasked`, 2026-10-02: a props audit flagged
    Figma-vs-code default differences and a queue row asked the operator to change a default the
    operator had already ruled all-on). Audits check names and value sets, not defaults.
13. **A branch more than one job pushes names every other job on it** and requires fetch + rebase
    immediately before each push; the thread messages each running job when the branch moves
    (three jobs shared `preview/companion-playground`; held only by that messaging, `session10-codify-candidates-2026-10-05` 2).
14. **A brief's done-when ends at the merge of its round** (`merge-each-approved-round-2026-10-06`).
    A brief that stacks a new round onto an unmerged branch is malformed: merge the approved round
    first, then brief the next from main.
15. **A block job starts from the banked per-block options ruling** (`preview-served-probe-and-block-ruling-first-2026-10-11`:
    a panel job was briefed from a fresh Figma sweep after the operator had already set each block's
    options). The brief names the ruling, says to merge current main into the tool branch, and lists
    the open PRs touching the block; the Figma sweep is for values only.
16. **A navigation, hover or transition brief names the operator's device and input** (`tap` on a
    phone, hover on desktop Chrome): "tap" was desktop Chrome on 2026-10-13, so the doer drove a click.
17. **A rule the job's doer already broke once is named in the Constraints line**, not only in the
    House rules block (`look-proof-at-operator-framing-2026-10-15` 5: an empty retrigger commit after a
    red Workers Build, against the House rules the brief already carried).
18. **A fix-round brief lists what stays the same** (DISC-169, `routing` HARD-RULES 18): the one thing the operator
    named is the whole change; everything else is a `Stays the same` list, and the doer's read-back repeats it. A
    mechanism change on a look thread is not a fix round: it needs the operator's yes first.
19. **A target named by reference is measured first** (`measure-the-operators-reference-before-matching-it-2026-10-15`): "match the
    less tall items" or "what I recorded" is measured on the operator's own artefact (screenshot at a known scale, the build he looked
    at, his recording) and the number goes in the brief, never a thread guess. A bug fix's red repro is the operator's recorded steps on
    the build he used; the doer's own path is an extra rep. When a look misses twice, stop building and show 2-3 static sketches on one
    page for a pick.
20. **Relayed operator feedback is banked as its final state with the whole sequence verbatim before acting** (send, withdraw,
    reinstate: `canvas-chrome-takes-board-viewport-tier-2026-10-13`). A brief says "red build: stop and report".
21. **Size from the tokens, not CLAUDE.md prose** (same lesson): tiered DS sizes (Action 28/32/44 in base-lg, 32/36/44 from 1440) are read
    from the generated tokens; prose such as "100=24 / 200=32 / 300=56" is stale.
22. **A brief about a site feature cites its card** (`docs/site/cards/<feature>.md`) as the source of current behaviour and rulings; any look or behaviour question drafted from it quotes those rulings (`doer-rules.md`). A description of what a feature does now is read from the running code or build; decision history gives intent only.
23. **Evidence paths in a brief are absolute** (`process-laws-2026-08-04`): a bare file name sent a reviewer to search the wrong tree and block a real result as fabricated.
