# Mechanical scripts — thread-only, never a doer dispatch

These mechanical job shapes are deterministic scripts under `hooks/scripts/`
(`scripts-not-agents`); the thread calls them directly, as standalone Bash calls,
never inside a brief.

| Trigger | Script | Replaces |
|---|---|---|
| A new queue or backlog row | `row-add.mjs --vault <root> --prefix PF --to backlog\|queue --text "…" [--searched "…" for a queue row]` — prints the new ID and, on stderr, `row-add: stage <both list files>` (it raises the next-free marker in both, so a commit stages both or the vault `lists` check fails; s76); numbers above every ID in the project's queue AND backlog (local + origin/main) under a lock; refuses a duplicate | any job or thread adding a row |
| "Build main to a preview version", from a Mac session (in cloud it refuses: the upload would end in a 401) | `release-build.mjs --repo <path> [--sha <sha>] [--dry-run]` | the haiku "build main to a preview version" job |
| A repo's `doer-rules.md` copy is due a resync | `rulebook-sync.mjs --source <discipline main> --repos <list> [--dry-run]` | the five-repo sync job |
| A design-handoff export needs vending into a DS repo | `ds-regen.mjs --export <zip\|dir> --repo <DS path> [--dry-run] [--vocab-portfolio <product repo>] [--no-vocab-index]` — prints the export's `changes` block + VALUE-DRIFT count; the thread still reads and rules on it. Default-on: after a successful regen it also rebuilds `vocabulary-index.mjs`'s index (tokens/components/motion-props/Figma<->code check) from the just-regenerated worktree, best-effort, writing to `--vocab-out` or `defaultVocabIndexPath()` (next to the script) when omitted — `--no-vocab-index` turns the step off | the DS regen job |
| Before a push that builds a preview, or when a build seems stuck | `env -u CLOUDFLARE_API_TOKEN NODE_USE_ENV_PROXY=1 node builds-check.mjs <repo> [--account <id>]` — asks Cloudflare which Workers Builds are running or queued for the repo; exit 0 none, 1 active (listed), 2 refused (message printed, never read as clear); account from `--account`, `CLOUDFLARE_ACCOUNT_ID`, or the only account at `/accounts` | hand-listed PRs |
| An open design build is ready, before its link goes out | `open-check.mjs <url\|file.html> [--widths 390,1440]` — loads at phone and desktop, one main and ordered headings, a skip link, visible focus on every Tab stop, calm under reduced motion, colours named and reused, at most 2 MB and 0.1 layout shift; each finding is fixed first | the read-back and House rules block on an open ask |
| A UI change is built, or an accessibility audit is asked for | `a11y-check.mjs <url\|file.html> [--widths 320,1440]` — the measured half of `markup-standard`'s accessibility pass: axe-core on WCAG 2.2 A and AA, reflow at 320px, a Tab walk (reached, no trap, focus shown, not hidden), 44px touch targets at a phone width, calm under reduced motion; each finding names its criterion | a hand-run axe pass |
| Before a merge, or to list what a repo already carries that does not belong | `repo-clean-check.mjs --repo <clone> [--base <ref>] [--head <ref>] [--tree]` — names evidence, large binaries, root probe scripts, handovers, a starter README and modules only their tests import; the merge gates refuse on it; a repo keeps a path by naming it in `.repo-clean.json` | the cleanup audit |
| A PR merged, or a repo's branch list has grown | `branch-retire.mjs --repo <owner/name> [--pr <n>] [--apply]` — retires branches a merged pull request or main keeps and replaced preview rounds, lists unmerged work for a look; the Mac runner runs it daily for the repos in the vault's `estate/mac-queue/retire-repos.txt`, `merge-after-review.mjs` runs it for the merged PR | hand-listed branch deletes |
| A reviewed PR is green and ready to land | `merge-after-review.mjs --pr <owner/repo#n> --repo <path> [--dry-run] [--then-build]` — refuses unless the PR records a gate-run tail PASS on its head sha (or, with no tail, all checks SUCCESS) and is mergeable | the thread's manual merge chain |

Each script accepts `--dry-run` and has its own law test driving it against a scratch git
repo (never a real remote) with `gh`/`pnpm` stubbed on `PATH`. Boundaries: a script never
edits product source; a non-zero exit prints exactly what it did not do. `thread-end.mjs`
chains `--then-merge <owner/repo#n> --repo <path> [--then-build]` to call
`merge-after-review.mjs` (then `release-build.mjs`) after a landed job's queue-row write.
