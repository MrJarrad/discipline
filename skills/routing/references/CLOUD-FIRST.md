# Cloud-first projects, Drop intake, the Mac bridge

Long-running work for cloud-eligible projects (portfolio, hoverboard) runs in cloud threads; each repo's
`CLAUDE.md` "Cloud sessions" holds its recipe (`2026-09-30-cloud-first-intake-and-mac-queue`).

- **Asset intake:** `~/JHD/Drop` syncs to private R2 `jhd-drop` (objects expire after 7 days, so a
  re-upload of an expired unchanged file does not happen); Drive My Drive/JHD/Drop is secondary
  (connector caps downloads at 10 MB). Read R2 by REST `/r2/buckets/jhd-drop/objects` — `wrangler r2
  object list` does not exist — with `CLOUDFLARE_ACCOUNT_ID` in the environment and in the brief.
- **Mac-only work** follows [MAC-JOBS.md](MAC-JOBS.md). A preview is made the way its project brief's
  **Preview.** line names (`present-for-review` § 4); a web one needs no Mac: a cloud session never uploads a version
  (the proxy replaces wrangler's upload token, a 401 every time; `cloud-upload-gate` refuses it), a push publishes it.
