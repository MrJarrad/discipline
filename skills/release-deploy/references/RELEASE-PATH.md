# Release path (DISC-172, session 25)

A release comes only from `main`, by `pnpm release:promote` in the product repo. **Its production check runs from a machine with direct internet** (a Mac job), never through the cloud egress proxy, which stalls about one request in four and rolled a good release back: a cloud releaseops job uploads and stops before promote, and the checker is never loosened. The command promotes, waits for
the build to settle, runs 12 real-Chromium repetitions against live, and rolls back on its own if they fail. No
hand-pushed `release` branch, no promote from a branch. Helper PRs open as **drafts**, so un-drafting is a
planned step the thread takes after the gates and review; a helper may do it itself only under ruling
`2026-10-15-agents-may-undraft-reviewed-prs` (passing gate run and reviewer verdict with no red finding; `routing` HARD-RULES 22). The gate evidence is the one
gate-run tail comment (`doer-rules.md` § Gate-run tail): one format, parsed by `merge-after-review.mjs` and
`thread-end.mjs`.


## Release follows merge (DISC-178, ruling `2026-10-15-release-follows-merge`)

Operator, 2026-10-15, on a "Release again?" row: "yes, ( can we fix this type of thing so i don't need to be involved)". When main holds changes already merged under the merge condition (gates green, reviewer verdict, and for a look change his yes), the **thread starts the release without asking**, except a change that alters what a visitor sees or does (next paragraph): release <- main PR, gate run, LIGHT review, then `pnpm release:promote` (settle, Chromium reps, auto-rollback). The operator hears the outcome after, in one line; it is never a `Needed from you` row. `row-add.mjs` refuses a queue row (or a `waiting on operator` backlog row) whose only ask is a release, and `needed-from-you.mjs` does not print one.

**A look or behaviour change is reviewed on preview before promote, and checked live after** (ruling `2026-11-26-look-changes-reviewed-on-preview-and-live`): Claude opens the changed page on preview at 375 and 1440, then sends the preview-ready card (`OPERATOR-REPLIES.md` § Communication forms) with before-and-after screenshots attached to the message, never committed; recommend promote, name hold. His tap is the go for `pnpm release:promote`; no tap, no promote. After promote, the same page is checked live at both widths and reported only if it broke. Dependency, build and copy-free refactor releases stay ask-free.

**Still the operator's:** anything that changes what production visitors may see (SITE_MODE holding -> live, a new public route, removing the holding page), and a release whose promote checks fail and auto-roll back twice. A row that carries one of these passes the guard; name the call in the row. Applies to jhd-portfolio now, other products once their release path has the same auto-rollback.

**"Release follows merge" means the product's own live path: read the product handover's release note before dispatching release-ops.** Portfolio main merges go live on preview.jarrad.design via Workers Builds; `release:promote` only updates jarrad.design (go-live, PF-797), so there is no per-merge release job for it (s73: one was dispatched).


## A restart is proven by pid equality (`process-laws-2026-08-04`)

A daemon restart is verified by the launchd job's pid equalling the pid `lsof` shows on its port, one process; a health 200 can come from a stray listener on the wrong process.

## A plugin schema bump releases the checker first, and shipped strings are checked at the source (s83)

A plugin's schema test reads the installed checker, so a schema bump ships only after the checker release is out. Text a plugin ships to the public (a note, a label, a message) is checked at its source for tracker ids and internal names, not at the toolkit import. DO: release the checker, then bump the schema; guard shipped text with a test (figma-plugins `shipped-text.test.mjs`). DON'T: bump first (figma-plugins' schema test read the old checker), or let an id reach the import (it surfaced there).

## After a discipline release: propose the setup-script refresh line (DISC-299, DISC-303, s81)

Operator ruling `2026-11-12-every-session-on-latest-plugin`: *"every new session should always be on the latest version of the plugin"*. This route does NOT meet that ruling: it needs one operator approval per release, because personal plans have no server-managed settings (the operator's admin page: "Organization settings are available on Claude Team and Enterprise plans"). The operator chose it anyway (2026-11-12, "yes to both"; DISC-303). A cloud session loads the plugin as of the Default environment's cached image (DISC-298), and any edit to the environment's setup script rebuilds the image.

**The step.** After each discipline release tag the thread runs `node <plugin>/hooks/scripts/setup-refresh-line.mjs --date <today> --release <version> --line`, reads the script with `get_environment`, and proposes the one-line change (the script's first line becomes `# plugin refresh <date> (discipline <version>)`) with `update_environment`: one approval card. The release job never edits the environment. **Batch:** at most one discipline release a day, so the card costs the operator one approval a day at most; merged work waits for the day's release.

**A discipline release is done only when the refresh line carries its version**: after the card is approved, read the script with `get_environment` and confirm its first line ends `(discipline <version>)`; a new session otherwise starts on the old release. **Check it.** In a fresh cloud session after the bump, `~/.claude/plugins/installed_plugins.json` names the released version with `installedAt` at session start, and no PLUGIN STALE line appears. A session that started before the bump stays on its old image.

Proved (s81): editing the setup script rebuilt the Default image. A fresh cloud session after the `# plugin refresh 2026-11-12` edit had discipline 1.199.0 installed at session start (`installedAt` the session's start time), while a session on the 8 Nov image had 1.184.0.

Unconfirmed (the docs do not say, nothing here tested): the image also rebuilds after about seven days (a model-extracted summary of a truncated page); `autoUpdate` runs in a cloud session (it did nothing in a headless start); a project plugin under `.claude/skills/` loads in a cloud session (the s81 probe saw it NOT load, while plain project skills and a repo SessionStart hook did, in a single-repo session); that a session started before the bump is never served the old image after it. DON'T: edit the environment from a release job, release more than once a day to feel current, or describe this route as meeting the ruling.

## Plugin releases: small batches (DISC-390, operator 2026-11-26)

The discipline plugin releases when five lessons or rulings are `queued`, or at the next merge to main, whichever comes first. `lesson-ledger.mjs <vault>` prints `release due` at five. The release job triages only those records (encode, merge into an existing line, or `skipped(<reason>)`), so the commit gate's empty-queue rule is met by a short pass, not a 45-record one. Each thread triages its own lessons at close-out (`routing` § Thread close-out).

**Lessons ship or say why not.** Every file in `fleet/lessons/` and `fleet/rulings/` carries `encoded: <semver> | pre-1.73.0 | queued | skipped(<reason>)`. At close-out a thread triages its own lessons: encode, merge into an existing rule, or `skipped(<reason>)`; `queued` only with the release it waits on; a lesson with no `encoded:` field is a close-out failure (`node <plugin>/hooks/scripts/lesson-ledger.mjs <vault-root>` names it). **Release checklist:** the commit gate refuses a `plugin.json` bump while any lesson or ruling is still `queued`, and `CHANGED.txt` names the lessons this version encoded.
