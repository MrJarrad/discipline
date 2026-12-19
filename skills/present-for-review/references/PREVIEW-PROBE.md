# Probe the served preview before relaying

Lessons `preview-served-probe-and-block-ruling-first-2026-10-11`, `served-preview-is-the-proof-2026-10-17`,
DISC-429, DISC-460. A green Workers Builds check run, a 200 or a pushed sha proves nothing about the build a preview
serves: the check run is a push-time placeholder, the real build lands 5 to 15 minutes later, builds can land
out of order, and a branch cut before a merged fix shows the fix missing (19 of 80 preview builds, 24 to 30
Nov). The operator then reports already-fixed issues and cannot review the change on its own.

1. **A stamped product: run `preview-check.mjs --url <link>`** (`hooks/scripts/`, `NODE_USE_ENV_PROXY=1` in a
   cloud session) and send the link only on exit 0. It reads the build the preview serves from its own
   `/api/build` and passes only when that is the branch head with all of main inside it AND the branch changes
   nothing from main beyond its declared scope (DISC-460: a fresh Time Circuits preview passed the older check
   while its trial branch also carried four unrelated preview-only trials, so its glow burst did not match
   preview.jarrad.design and he caught it). The scope is the `Preview scope:` line in the body of the open PR
   whose head the preview is (globs, e.g. `Preview scope: src/lib/time-circuits-*.ts, rebuild/**`); push every
   preview from that PR's head. Exit 1 the build has not landed (or the link is old), exit 2 merge main in and
   push, exit 4 a file outside the scope, no scope line, or no open PR whose head it is: take the leftovers out
   or cut a fresh branch from main with only this change, never widen the scope to fit them (a glob may not start with a wildcard). The pass names the
   scope; the link message names those differences from preview.jarrad.design, and nothing else differs. The
   `preview-link-gate` hook runs the same check on every message
   carrying a stamped preview link and blocks it on any failure. `/api/build` sits behind Cloudflare Access:
   a cloud session's proxy authorises it; elsewhere the check fails closed (exit 3), so send from cloud. Which previews are stamped is each project's brief (DISC-545): the hosts in its `preview-stamp:` and the main preview in
   `preview-base:` (today the Portfolio's: its workers.dev previews and preview.jarrad.design). A project joins by serving `/api/build`,
   one clean trial walk of its own preview, then those two lines in its brief; no script changes.
2. **A product with no stamp yet:** build the preview by its brief's **Preview.** line (the route; the `preview-hosts` its link must sit on), then, once the Cloudflare builds API shows the build for your sha as the latest
   successful one for the branch (the check run's summary lists `Version ID:`), load the served page in headless
   Chromium and find a string only your sha has (a class, copy or constant from the diff, in the served chunks or
   CSS; lazily loaded CSS is referenced from the JS chunks, not the HTML). Poll about a minute.
3. A push with no diff in the built repo does not rebuild: merge main in. Never push an empty commit.
4. A design-system change merges to DS main first; the preview builds from it.
5. A version list (`/workers/scripts/<script>/versions`) shows whether an upload happened at all.
6. One preview build per repo is in flight at a time (`routing` rule 16): Cloudflare terminates a build when another push lands beside it (14 Dec, a thread's branch and its preview branch pushed together). A push stops being in flight when
   the served build shows it, OR the build reports failed, OR 15 minutes pass unmoved: an unmoved preview is a
   failed build until shown otherwise (it can fail silently, and the Builds log may be unreadable to the
   session token). Then the next real commit rebuilds it: never an empty commit.
7. Before a push, ask Cloudflare instead of listing PRs by hand: `builds-check.mjs <repo>` (`routing`
   `references/MECHANICAL-SCRIPTS.md`) exits 1 while any Workers Build is running or queued for the repo.

## Live walk

Every preview link for UI work, look or behaviour, static or moving, is walked first by `hooks/scripts/live-walk.mjs`
(ruling `2026-10-18-live-walk-before-look-links`, rewritten for DISC-471). The walk compares the preview with a **base**:
the link he last approved for this work (the preview log has it), else main's preview, the default for a portfolio
preview. It drives both the same way, desktop and mobile, in every combination of the states the change touches
(`--state time-circuits=on,off`, each flag or mode on and off): load, the pointer over every control, a trackpad stream
to the middle and the bottom, mouse notches back to the top. Then, on both sides, on a desktop it films the pointer coming over and leaving one
element of each kind that has a hover (a `:hover` rule that paints or an enter handler: the gallery cards), and it
opens one overlay of each kind (Read, the Glossary, the CV: any `aria-haspopup`, or `aria-expanded` with
`aria-controls`, opener) with a real click or tap and films it opening and closing. Films step the page's own time (timers, frames, transitions and
video held, one picture per 32 ms) and each stop is read once nothing on the page still moves, so a build walked twice
gives the same verdict however slowly the machine paints, and the base is filmed under the same conditions: one walk is
enough, never re-run to shake a finding loose. It reports what he would otherwise find, wherever it is: a control without a pointer cursor,
inside an open overlay too (its close above all), a sideways scroll, a page error, anything that vanished, appeared,
moved or paints differently from the base, or sits under another layer, content jammed against the edge of its box
(at load and inside each open overlay, `lib/inset-lib.mjs`), and on each hover in and out and each opening and closing a flash, a
change that snaps the rest of the way in one frame, a close or a hover that leaves something lit, or an overlay that will not
close (one the base shows too, and no worse, is listed, not held; a hover or overlay it could not finish, or one past the most it films a page (12 hover kinds, 8 overlay kinds), is reported unwalked; one past the most holds the link until `live-walk.mjs` films it, never cleared with `--intended`). Each finding is fixed, or, when it is the change the
link is for, passed back with `--intended <id>` and named in the Check list. `preview-link-gate` refuses a branch
preview link until the walk of the commit it serves has nothing unaccounted (main's preview is the base, not walked). When he sends a recording, walk the same states beside the frame read and say which of
his issues it confirms, corrects or adds to.

## Link checks

The one before-the-link list, in order: the probe above (item 1 or 2), the live walk (§ Live walk), then all five checks below.

- **The build that uploaded, not a skipped build's badge.** A green build on a branch the product's build script skips is not the preview: its log says it skips the upload. Read that log line, never the "Deployment successful" badge, and name the id of the build that uploaded before sending a link or releasing the next build (s46, s47).
- **The link opens in the state to review.** Open it cold, as the operator will, before sending. A state a cold load cannot reach (a toggle hidden on that page, a mode, a panel) gets a preview-only URL flag that opens it (`?time-circuits=on`, `?mode=holding`) and the link carries the flag (s45, DISC-231).
- **The link goes to the easiest place to review the change.** Link the page where the operator will see or hear the difference most plainly, and name that difference; a page where only a measured value moved is not that (PF-1125: a dark-mode token change linked on pages where the change is hard to see). A state a cold load cannot reach gets a flag (check above). When no live page shows the change, say so in the message and send no link (DISC-248).
- **A "fixed" look link cites its before and after by URL, and names the widths measured, and the operator's band is among them** (s65: PF-1329 went out on dev-server numbers because the production build's port was taken; a footer fix measured at 800px failed at lg+): the before on the unfixed production site, the after on the deployed preview. A local production-build number counts only with that build's own startup line shown. The full breakpoint sweep still follows the yes.
- **An SSR or hydration fix is proven by two cold runs on the deployed preview** before the link; a local pass is not that proof (s46: a fix green locally failed on the deployed Worker).

## Build status comes from the builds API (s78)

Every push to a branch the product builds starts a Workers build, a moved branch included (builds API, 14 Dec: one preview branch built on each of three pushes in an hour). A preview that does not show a push is a build that failed, was terminated (item 6) or has not landed: PF-1562 waited about 25 minutes on a guessed URL. DO: read build status from the Cloudflare builds API (`builds-check.mjs`, credential injected). DON'T: poll a guessed URL, or push a new branch to force a build.

## "Live", "up to date" and "behind" read the host

Say a feature is live, up to date or behind on a host only after fetching that host's served page for the feature and reading the zone routes for the hostname. A merge, a release record or a green build proves none of it: a feature behind a flag that was on only for `preview/*` builds was called live and was missing on the production host. A flag-gated feature's PR names the hosts where the flag is on.
