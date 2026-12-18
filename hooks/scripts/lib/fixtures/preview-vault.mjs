// A vault of briefs carrying preview routes, for the DISC-544 tests (preview-routes, preview-link-gate, merge-review-gate).
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function fakeVault() {
  const root = mkdtempSync(join(tmpdir(), "routes-"));
  const brief = (p, fm) => { mkdirSync(join(root, "projects", p), { recursive: true }); writeFileSync(join(root, "projects", p, `${p}-brief.md`), `---\nkind: brief\n${fm}\n---\n# ${p}\n`); };
  brief("tally", "repos: [MrJarrad/tally]\npreview: artifact\npreview-hosts: [claude.ai/artifact]");
  brief("portfolio", "repos: [MrJarrad/jhd-portfolio]\npreview: web\npreview-hosts: [preview-*-jhd-preview-staging.jh-229.workers.dev, preview.jarrad.design]\npreview-stamp: [preview-*-jhd-preview-staging.jh-229.workers.dev, preview.jarrad.design]\npreview-base: https://preview.jarrad.design");
  /* Hoverboard lists portfolio hosts as places its link may live but has not joined the walk: no stamp, no base. */
  brief("hoverboard", "repos: [MrJarrad/jhd-hoverboard]\npreview: web\npreview-hosts: [jhd-hoverboard-preview.jh-229.workers.dev, preview-*-jhd-preview-staging.jh-229.workers.dev]");
  brief("squish", "repos: [MrJarrad/squish]\npreview: native");
  brief("discipline", "repos: [MrJarrad/discipline, MrJarrad/handoff-css]\npreview: none");
  brief("canvas", "repos: [MrJarrad/canvas]\npreview: missing\npreview-row: CV-9");
  brief("old", "kind: brief");
  return root;
}
