# Release gate

Last gate before production. You do not re-review the diff — you release a named scope by
its path (`SKILL.md` § Which path) and verify reality matches the claim.

## Preconditions (all required)

- Review complete with **no red finding open** on record — every merge has a reviewer verdict first, however small (records-only vault PRs excepted, HARD-RULES 6)
- **The brief states the review record** — tier, rounds, last verdict. A merge brief
  that says "no reviewer" is refused by the harness, and rightly: a merge is
  only as good as the record behind it. Fix and merge are **separate dispatches** until the
  fix has been reviewed, and a refused merge is never handed to another thread to run instead.
- A passing gate-run tail on the **exact HEAD** being released
- Working tree clean
- Scope named (branch or commit range) — release exactly that, never a branch the brief does not name
- The operator's go only where `routing` OPERATOR-REPLIES § What needs Jarrad lists one: a look or behaviour change and a visitor-facing switch (`RELEASE-PATH.md` § Release follows merge); a plugin release needs none
- One release at a time — queue, don't interleave

Any gap → stop, name it, don't release.

## Evidence

- The pre-release remote sha, recorded before the release, for a one-line rollback.
- The remote ref moved (`git ls-remote` / compare shas).
- If a live URL is named, poll until new content or timeout; report what you saw.

Return the **Fixed evidence return**: `doer-rules.md` § Fixed evidence return.

## Safety

- Surfaced deploy failure beats false "shipped."
- Never force-push; never release with a red finding open.
- Settings, permissions and a blocked command: `doer-rules.md` § Repo and safety.
