#!/usr/bin/env node
// inset-check — is anything on this page jammed against the edge of the box it sits in? (DISC-517)
// Why. Tally's select chevrons sat against the trigger's border and the journey canvas's buttons touched its edge
// (Jarrad, 14 Dec 2026). design-craft's "nothing crammed" was prose, audit-build needs a Figma frame and the live walk
// only compares a preview with a base, and walks only portfolio previews. This loads any page (a product's preview, a
// local build, an artifact's served page), at desktop 1440 and mobile 390, measures every framed box at rest and with
// each kind of overlay open (aria-haspopup, or aria-expanded=false: a select's listbox, a menu, a popover), and judges
// each inset against the page's own spacing step (lib/inset-lib.mjs says the rules and what is not judged).
//   node inset-check.mjs --url <url> [--viewport desktop|mobile] [--unit <px>] [--json]
// Exit 0 nothing jammed · 1 findings (each names the box, side, gap, least allowed and the inset to give it) · 3 could not load.
import { createRequire } from "node:module";
import { join } from "node:path";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromiumLaunchOptions } from "./lib/browser-launch.mjs";
import { readInsetsInPage, insetFindings, measureNativeArrows } from "./lib/inset-lib.mjs";

export const EXIT = { OK: 0, FINDINGS: 1, UNREADABLE: 3 };
export const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844, isMobile: true, hasTouch: true },
];
const MAX_OVERLAYS = 12;

export function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => argv[++i];
    if (a === "--url") o.url = v();
    else if (a === "--viewport") o.only = v();
    else if (a === "--unit") o.unit = Number(v());
    else if (a === "--json") o.json = true;
    else if (a === "--help") o.help = true;
  }
  return o;
}

/* In the page: one opener per kind (tag, popup, target, class), and what a press newly shows. */
const pageOpeners = () => {
  const kinds = new Set(), out = [];
  for (const el of document.querySelectorAll("[aria-haspopup]:not([aria-haspopup=false]),[aria-expanded=false]")) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || el.matches(":disabled,[aria-disabled=true]") || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const kind = [el.tagName, el.getAttribute("aria-haspopup"), el.getAttribute("role"), String(el.className)].join("|");
    if (kinds.has(kind)) continue;
    kinds.add(kind); out.push(el);
  }
  return out;
};
const markBefore = () => { window.__insetBefore = new WeakSet([...document.querySelectorAll("body *")].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))); };
const markOpened = () => {
  document.querySelectorAll("[data-inset-open]").forEach((e) => e.removeAttribute("data-inset-open"));
  const fresh = [...document.querySelectorAll("body *")].filter((e) => !window.__insetBefore.has(e) && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width >= 1);
  const set = new Set(fresh);
  let n = 0;
  for (const el of fresh) if (!set.has(el.parentElement)) { el.setAttribute("data-inset-open", ""); n++; }
  return n;
};
const label = (el) => (el.getAttribute("aria-label") || el.innerText || el.tagName.toLowerCase()).replace(/\s+/g, " ").trim().slice(0, 32);

export async function check({ url, only, unit, require: req = createRequire(join(process.cwd(), "x")) }) {
  const { chromium } = req("playwright");
  const browser = await chromium.launch(chromiumLaunchOptions());
  const findings = [], opened = [];
  try {
    for (const vp of VIEWPORTS.filter((v) => !only || v.name === only)) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
      const page = await context.newPage();
      const res = await page.goto(url, { waitUntil: "load", timeout: 45000 });
      if (res && res.status() >= 400) throw new Error(`${url} answered ${res.status()}`);
      await page.waitForTimeout(800);
      const home = page.url();
      findings.push(...insetFindings(await measureNativeArrows(page, await page.evaluate(readInsetsInPage, { unit })), { viewport: vp.name, state: "at rest" }));
      const count = Math.min(MAX_OVERLAYS, await page.evaluate((f) => eval(`(${f})`)().length, pageOpeners.toString()));
      for (let j = 0; j < count; j++) {
        const h = (await page.evaluateHandle(([f, n]) => eval(`(${f})`)()[n] ?? null, [pageOpeners.toString(), j])).asElement();
        if (!h) continue;
        const name = await h.evaluate(label);
        await h.scrollIntoViewIfNeeded().catch(() => {});
        await page.evaluate(markBefore);
        await h.click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(500);
        if (page.url().split("#")[0] !== home.split("#")[0]) { await page.goto(home, { waitUntil: "load" }); continue; } // a link, not an overlay
        const n = await page.evaluate(markOpened);
        if (n) {
          opened.push(`${vp.name}: ${name}`);
          findings.push(...insetFindings(await measureNativeArrows(page, await page.evaluate(readInsetsInPage, { within: "[data-inset-open]", unit })), { viewport: vp.name, state: `${name} open` }).map((f) => ({ ...f, key: `${f.key} in ${name}` })));
        }
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
        if (await page.evaluate(() => document.querySelectorAll("[data-inset-open]").length && [...document.querySelectorAll("[data-inset-open]")].some((e) => e.checkVisibility()))) await page.goto(home, { waitUntil: "load" });
      }
      await context.close();
    }
  } finally { await browser.close(); }
  return { findings, opened };
}

async function main(argv) {
  const o = parseArgs(argv);
  if (o.help || !o.url) {
    console.error("Usage: node inset-check.mjs --url <url> [--viewport desktop|mobile] [--unit <px>] [--json]\nExit 0 nothing jammed · 1 findings · 3 could not load.");
    process.exit(o.help ? 0 : EXIT.UNREADABLE);
  }
  let r;
  try { r = await check(o); } catch (e) { console.error(`inset-check: could not check ${o.url}: ${String(e.message).split("\n")[0]}`); process.exit(EXIT.UNREADABLE); }
  if (o.json) console.log(JSON.stringify(r, null, 2));
  const said = `${r.opened.length} overlay(s) opened${r.opened.length ? ` (${r.opened.join("; ")})` : ""}`;
  if (!r.findings.length) { if (!o.json) console.log(`inset-check: nothing jammed against an edge, at rest or open; ${said}.`); process.exit(EXIT.OK); }
  console.error(`inset-check: ${r.findings.length} inset(s) under the page's spacing step; ${said}:`);
  for (const f of r.findings) console.error(`  ${f.viewport}, ${f.state}: ${f.detail}`);
  process.exit(EXIT.FINDINGS);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) main(process.argv.slice(2));
