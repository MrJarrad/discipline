#!/usr/bin/env node
/* open-check — the one check an open design build passes before the operator sees its link
   (`doer-rules.md` § Size class, `2026-12-03-open-pieces-are-briefed-lean`). It catches what a
   lean brief was seen to lose, so quality comes from a check after the build, never from
   process before it. Drives the page in Chromium at a phone and a desktop width.

     node open-check.mjs <url | file.html> [--widths 390,1440]

   Checks, each a finding with the width it was seen at:
     loads      no page error, console error or failed request; no sideways scroll
     landmarks  one <main>, one <h1>, heading levels never skip; a page with links or buttons
                before <main> opens with a skip link to it
     focus      every element reached with Tab shows a focus indicator (an outline, or a box
                shadow, border or background that changes on focus)
     motion     with reduced motion asked for, nothing is still animating after the page settles
     values     colours are named once and reused: at most 10 declarations, or 30% of the colour
                declarations, write a raw colour outside a custom property
     weight     the page transfers at most 2 MB and shifts layout by at most 0.1 (CLS)

   Prints one JSON line {"openCheck":{"target","ok","findings":[{check,width,what}],"numbers":{…}}};
   exit 0 clean, 1 on a finding, 2 when the page or the browser could not be driven. */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { chromiumLaunchOptions } from "./lib/browser-launch.mjs";

/* Playwright as the machine has it: the project's own, or the global one a cloud container ships (NODE_PATH reaches only require). */
export const loadPlaywright = () => createRequire(import.meta.url)("playwright");

export const LIMITS = { rawColours: 10, rawShare: 0.3, bytes: 2 * 1024 * 1024, cls: 0.1, tabStops: 60 };

/* Runs in the page: structure and colour declarations. */
function readPage() {
  const out = { mains: document.querySelectorAll("main, [role=main]").length, h1: document.querySelectorAll("h1").length, skips: [], beforeMain: 0, skipLink: false, raw: 0, named: 0, overflow: document.documentElement.scrollWidth - window.innerWidth };
  let last = 0;
  for (const h of document.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    const level = Number(h.tagName[1]);
    if (last && level > last + 1) out.skips.push(`h${last} to h${level} at "${h.textContent.trim().slice(0, 40)}"`);
    last = level;
  }
  const main = document.querySelector("main, [role=main]");
  const focusable = [...document.querySelectorAll("a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])")];
  if (main) out.beforeMain = focusable.filter((el) => main.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING).length;
  const first = focusable[0];
  const target = first?.getAttribute("href")?.startsWith("#") && document.getElementById(first.getAttribute("href").slice(1));
  out.skipLink = Boolean(target && main && (target === main || main.contains(target) || target.contains(main)));
  const colour = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/i;
  const walk = (rules) => {
    for (const r of rules) {
      if (r.cssRules) walk(r.cssRules);
      if (!r.style) continue;
      for (const prop of r.style) {
        if (prop.startsWith("--")) continue;
        const v = r.style.getPropertyValue(prop);
        if (/var\(--/.test(v)) out.named++;
        else if (colour.test(v)) out.raw++;
      }
    }
  };
  for (const sheet of document.styleSheets) { try { walk(sheet.cssRules); } catch { /* a cross-origin sheet is not the build's own */ } }
  return out;
}

/* Runs in the page: what the focused element looks like, to compare with how it looked unfocused. */
function look(el) {
  const cs = el.ownerDocument.defaultView.getComputedStyle(el);
  return { outline: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0, shadow: cs.boxShadow, border: cs.borderColor + cs.borderWidth, background: cs.backgroundColor, text: cs.textDecorationLine + cs.color };
}

export const FOCUSABLE = "a[href], button, input, select, textarea, summary, iframe, [tabindex]:not([tabindex='-1'])";

/* Runs in the page after a Tab: the element that really holds focus (through open shadow roots and
   same-origin frames, since document.activeElement stays on the host or the <iframe> while focus moves
   inside it), whether it shows focus, and whether anything on top of it hides it whole (WCAG 2.4.11:
   checked at its centre and four inset corners, in its own document). A cross-origin frame or a closed
   shadow root cannot be seen into: its stop is marked opaque. */
function stop(lookSrc) {
  const look = new Function(`return (${lookSrc})`)();
  let el = document.activeElement, opaque = false;
  if (!el || el === document.body || el === document.documentElement) return null;
  for (;;) {
    if (el.shadowRoot?.activeElement) { el = el.shadowRoot.activeElement; continue; }
    if (el.tagName === "IFRAME") {
      let inner = null;
      try { inner = el.contentDocument?.activeElement; } catch { /* cross-origin */ }
      if (inner === undefined || (inner === null && !el.contentDocument)) { opaque = true; break; }
      if (inner && inner !== el.contentDocument.body && inner !== el.contentDocument.documentElement) { el = inner; continue; }
    }
    // An element that cannot take focus itself yet holds it is a host whose closed shadow root has the
    // focus inside it, out of sight.
    if (!el.matches("a[href], area[href], button, input, select, textarea, summary, iframe, object, embed, audio[controls], video[controls], [tabindex], [contenteditable]")) opaque = true;
    break;
  }
  if (!window.__ids.has(el)) window.__ids.set(el, window.__ids.size);
  const was = window.__before.get(el), now = look(el);
  const shown = now.outline || (was ? (now.shadow !== was.shadow || now.border !== was.border || now.background !== was.background || now.text !== was.text) : now.shadow !== "none");
  const doc = el.ownerDocument, win = doc.defaultView;
  const r = el.getBoundingClientRect(), ix = Math.min(4, r.width / 4), iy = Math.min(4, r.height / 4);
  const points = [[r.x + r.width / 2, r.y + r.height / 2], [r.x + ix, r.y + iy], [r.right - ix, r.y + iy], [r.x + ix, r.bottom - iy], [r.right - ix, r.bottom - iy]]
    .filter(([x, y]) => x >= 0 && y >= 0 && x < win.innerWidth && y < win.innerHeight);
  const root = el.getRootNode();
  const hit = (x, y) => (root.elementFromPoint ? root.elementFromPoint(x, y) : doc.elementFromPoint(x, y));
  const covered = (x, y) => { const top = hit(x, y); return top && top !== el && !el.contains(top) && !top.contains(el); };
  const obscured = !opaque && (r.width < 1 || r.height < 1 || points.length === 0 || points.every(([x, y]) => covered(x, y)));
  const segmented = el.tagName === "INPUT" && /^(date|time|datetime-local|month|week)$/.test(el.type);
  return { id: window.__ids.get(el), opaque, segmented, shown: opaque || Boolean(shown), obscured, name: `<${el.tagName.toLowerCase()}> "${(el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || el.getAttribute("name") || "").trim().slice(0, 30)}"` };
}

/* tabWalk(page, limit) — the keyboard walk both checks share. Remembers each focusable element's
   unfocused look, then presses Tab until focus leaves the page, comes back to the first stop, stops
   moving (a trap), or the limit is reached. Focus can move where the page cannot see it while
   document.activeElement stays put: inside a cross-origin frame, a closed shadow root, or the parts of
   a native date or time field. So a stop that repeats is pressed on up to REPEAT more times; only focus
   that never leaves is a trap. Presses hidden inside a frame or closed root are counted in `opaque`;
   a date field's own parts are visible and are not.
   Returns { focusable, stops, trapped, finished, opaque }. */
export const REPEAT = 12;
export async function tabWalk(page, limit) {
  const focusable = await page.evaluate(([lookSrc, sel]) => {
    const look = new Function(`return (${lookSrc})`)();
    window.__ids = new Map();
    window.__before = new Map([...document.querySelectorAll(sel)].map((el) => [el, look(el)]));
    return window.__before.size;
  }, [look.toString(), FOCUSABLE]);
  const tab = async () => { await page.keyboard.press("Tab"); return page.evaluate(stop, look.toString()); };
  const stops = [];
  let trapped = false, finished = false, opaque = 0;
  for (let presses = 0; presses <= limit; presses++) {
    let s = await tab();
    const last = stops[stops.length - 1];
    if (s && last && s.id === last.id) {
      let n = 0;
      while (n < REPEAT && s && s.id === last.id) { s = await tab(); n++; }
      if (s && s.id === last.id) { trapped = !last.opaque; if (last.opaque) opaque += n; break; }
      if (!last.segmented) { opaque += n; Object.assign(last, { opaque: true, shown: true, obscured: false }); }
    }
    if (!s) { finished = stops.length > 0; if (finished) break; continue; }
    if (stops.length && s.id === stops[0].id) { finished = true; break; }
    stops.push(s);
    if (stops.length >= limit) break;
  }
  return { focusable, stops, trapped, finished, opaque };
}

export async function check(target, { widths = [390, 1440], chromium } = {}) {
  const url = /^https?:\/\//.test(target) ? target : pathToFileURL(resolve(target)).href;
  if (url.startsWith("file:") && !existsSync(resolve(target))) throw new Error(`no file at ${target}`);
  const findings = [], numbers = {};
  const add = (check, width, what) => { if (!findings.some((f) => f.check === check && f.what === what)) findings.push({ check, width, what }); };
  const browser = await chromium.launch(chromiumLaunchOptions());
  try {
    for (const width of widths) {
      const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : 900 } });
      page.on("pageerror", (e) => add("loads", width, `page error: ${String(e.message).split("\n")[0]}`));
      page.on("console", (m) => { if (m.type() === "error") add("loads", width, `console error: ${m.text().split("\n")[0].slice(0, 160)}`); });
      page.on("requestfailed", (r) => add("loads", width, `request failed: ${r.url().slice(0, 160)}`));
      await page.addInitScript(() => { window.__cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch {} });
      await page.goto(url, { waitUntil: "load", timeout: 30000 });
      await page.waitForTimeout(1500);

      const p = await page.evaluate(readPage);
      if (p.overflow > 1) add("loads", width, `the page scrolls sideways by ${p.overflow}px`);
      if (p.mains !== 1) add("landmarks", width, `${p.mains} <main> elements; a page has exactly one`);
      if (p.h1 !== 1) add("landmarks", width, `${p.h1} <h1> elements; a page has exactly one`);
      for (const s of p.skips) add("landmarks", width, `heading levels skip: ${s}`);
      if (p.beforeMain > 0 && !p.skipLink) add("landmarks", width, `${p.beforeMain} links or buttons come before <main> and the page does not open with a skip link to it`);
      if (p.raw > LIMITS.rawColours && p.raw / (p.raw + p.named) > LIMITS.rawShare) add("values", width, `${p.raw} declarations write a raw colour and ${p.named} use a named value; name each colour once as a custom property and reuse it`);

      const perf = await page.evaluate(() => ({ bytes: performance.getEntriesByType("resource").reduce((n, r) => n + (r.transferSize || r.encodedBodySize || 0), 0) + (performance.getEntriesByType("navigation")[0]?.transferSize || 0), cls: window.__cls }));
      if (perf.bytes > LIMITS.bytes) add("weight", width, `the page transfers ${(perf.bytes / 1048576).toFixed(1)} MB; the limit is 2 MB`);
      if (perf.cls > LIMITS.cls) add("weight", width, `layout shifts by ${perf.cls.toFixed(2)} while loading; the limit is 0.1`);

      // Focus: Tab through and compare each stop's look with how it looked unfocused.
      const walk = await tabWalk(page, LIMITS.tabStops);
      const bare = [...new Set(walk.stops.filter((s) => !s.shown).map((s) => s.name))];
      const before = walk.focusable;
      if (bare.length) add("focus", width, `${bare.length} element(s) show no focus indicator when reached with Tab: ${bare.slice(0, 5).join(", ")}`);
      numbers[width] = { rawColours: p.raw, namedValues: p.named, bytes: perf.bytes, cls: Number(perf.cls.toFixed(3)), tabStops: before };
      await page.close();
    }
    // Reduced motion, once, at the first width.
    const page = await browser.newPage({ viewport: { width: widths[0], height: 844 }, reducedMotion: "reduce" });
    await page.goto(url, { waitUntil: "load", timeout: 30000 });
    await page.waitForTimeout(2500);
    const moving = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && (a.effect?.getComputedTiming().activeDuration || 0) > 500).length);
    if (moving) add("motion", widths[0], `${moving} animation(s) still running with reduced motion asked for; stop or shorten them under prefers-reduced-motion`);
    await page.close();
  } finally { await browser.close(); }
  return { target, ok: findings.length === 0, findings, numbers };
}

if (process.argv[1] && process.argv[1].endsWith("open-check.mjs")) {
  const target = process.argv.slice(2).find((a) => !a.startsWith("--") && a !== process.argv[process.argv.indexOf("--widths") + 1]);
  const w = process.argv.indexOf("--widths");
  if (!target) { console.error("usage: node open-check.mjs <url | file.html> [--widths 390,1440]"); process.exit(2); }
  try {
    const { chromium } = loadPlaywright();
    const r = await check(target, { chromium, ...(w > 0 ? { widths: process.argv[w + 1].split(",").map(Number) } : {}) });
    console.log(JSON.stringify({ openCheck: r }));
    for (const f of r.findings) console.error(`open-check: ${f.check} (${f.width}px): ${f.what}`);
    process.exit(r.ok ? 0 : 1);
  } catch (e) { console.error(`open-check: could not run — ${String(e.message).split("\n")[0]}`); process.exit(2); }
}
