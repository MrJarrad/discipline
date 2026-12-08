---
name: status-board
description: >-
  Use when a project needs its own Status Board, every board must be updated to the latest code, or a board comment
  goes unanswered: an artifact page copied from one master.
---

# Status Board

**Trigger:** set up a project's board, push a board change to all boards, or debug a board whose comments do not wake an agent.

**Boards replace Status docs** (ruling `2026-11-30-status-boards-replace-status-docs`): a project's board is where its status lives and its Goals column shows its goals; `skills/routing/references/OPERATOR-REPLIES.md` § The Status Board says how the Status rules read on a board.

**Anti-trigger:** writing a backlog or queue row (`vault-write`); changing the board's look or code (that is a build in the private board source repo, then "Update every board" below).

## How it works

One master artifact ("Board Template") holds `board.js` and `board.css`. Each project's board is a small shell page that copies those two files from the master with a publish (`files: {"board.js": {artifact: <master url>, path: "board.js"}, ...}`) and sets `window.BOARD_CONFIG = {title, project, tasks}`. Every board therefore runs identical code; only its config and its own database differ. The copy is a snapshot: a master change reaches a board when that board is re-published. The registry (`fleet/status-board-registry.md`) lists the master URL, the board source repo, every board's URL and its task id. The board source carries licensed code: it lives in a private repo, never in the vault, never in this plugin.

## Create a board (a thread in that project, so its task's threads land there)

Every project has one. A new product gets it in `new-product` step 4; any other project (a split-out, a renamed one) gets it from its coordinator: `board-missing.mjs` tells the coordinator (once per 12 hours) while the registry shows none, and the coordinator starts a "Create Status Board" thread in its own project without asking Jarrad.

1. Read the registry (in the vault; ask the operator for the master URL if the thread has no vault). Do not create a second board for a project already listed.
2. Publish the shell ([shell template](references/shell.html); leave the task id as `PENDING` until step 5) with the two files copied from the master and the standard capabilities (`db` rules: cards and meta admin-write, comments interact-write; `mcp`: Claude Code Remote, tool `fire_trigger`). Keep the returned URL.
3. Seed `cards` from the project's backlog rows (one document per row: id, title, line, project, status, assignee, order, body); the `project` value must match one in the board's project map. Seed `goals` from the brief's Goals, one row per goal (finish line, number now, how it is counted); a brief with none gets one "needs a goal" row, never an invented goal (the vault's `coordinator/board-goals-seed.md`).
4. Create the project's comment task from [the task prompt](references/comment-task-prompt.md): a scheduled task, no schedule, a fresh thread per run, with the board URL in the prompt. Keep its id.
5. Re-publish the shell with the task id in `BOARD_CONFIG.tasks` (an `edits` publish on the same file path; omit `capabilities` so the first publish's stay, because `{}` clears them).
6. Press Comment on a card once and read the store: the reply and the answered flag must be there before you call it done.
7. Write the board URL and task id into the registry and the project brief.

## Keeping a board current

After any row change: list the board's `cards` (db_list, limit 1000; add a `goals` read when goals changed), run `status-layout.mjs --vault <vault> --projects <PFX,...> --board-json <the read>` (`--goals-json`, `--set ROW=state --line ROW=text`), send each of its `batches` as one db_write call (the ops come ready, pinned to the versions read), then list the cards again. `board-stop.mjs` holds a turn that changed rows (a backlog or queue edit, `row-add`, `thread-end`) until a read of that board after the change is in step; the board for a prefix is the registry row whose Holds column names it. `answered` cards are banked like chat answers; `lookPending` closes on his yes; `unknown` means pull the vault.

## Ideas and promotion

Every board has an **Ideas** column (status `idea`). A card's stage: **Idea**, then **Explored** (card field `explored` true: research and a rough scope attached), then **Promoted** only on the operator's "go": a written goal is added, the row's status becomes `open` and the card moves to Backlog. A brand-new idea with no project goes on the Ideas board only; on "go" it becomes its own project and board (`new-product`, then "Create a board"). An idea untouched for 30 days shows a keep-or-drop line on its card until he decides (keeping refreshes the Raised date, exploring does too). Seeding: a backlog row with status `idea` or `explored` becomes an `idea` card.

## Update every board

Build the board source (`vite build -c vite.shared.config.ts`), put the two output files in the master and re-publish it, then for each board in the registry re-publish its shell so `board.js` and `board.css` are copied afresh. Config and data are not touched. Check one board loads before the next. Do not edit a board's copied files by hand.

## Comments that go unanswered

The page can only fire a task with no text, so the task must read unanswered comments (agent false, answered false) from the store itself. Check in order: the board declares the `mcp` capability and the `fire_trigger` tool; the task id in `BOARD_CONFIG.tasks` exists (`get_trigger`); the prompt names this board's URL; replies use the real clock (`date -u`), never an invented time. A task cannot be updated once created with no schedule: delete it and create it again.

## Limits

Each comment is one agent run and one new thread in the project. A board per project has no all-projects overview unless a snapshot is kept. Artifact types cannot hold this: only core types exist and none can be published.
