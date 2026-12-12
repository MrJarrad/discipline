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

/* Runs on the focused element itself (`this`), found through the browser's accessibility tree, so it
   is the real one even inside a closed shadow root, a frame, or a native field's own parts. A part
   inside a built-in control (a date field's month, a video's buttons) is judged on the control. Says
   whether it shows focus and whether anything on top of it hides it whole (WCAG 2.4.11: checked at its
   centre and four inset corners, in its own document). */
function stopOn(lookSrc) {
  const look = new Function(`return (${lookSrc})`)();
  const part = this;
  if (!part.isConnected) return { gone: true }; // removed as it took focus: nothing on screen to judge
  let el = part;
  const root = el.getRootNode();
  if (root instanceof el.ownerDocument.defaultView.ShadowRoot && /^(INPUT|TEXTAREA|SELECT|VIDEO|AUDIO|DETAILS)$/.test(root.host.tagName)) el = root.host;
  let top = window.top; // a frame of another origin cannot write to the top page: it keeps its own record
  try { top.__ids ??= new Map(); } catch { top = window; top.__ids ??= new Map(); }
  top.__before ??= new Map();
  if (!top.__ids.has(el)) top.__ids.set(el, top.__ids.size);
  const was = top.__before.get(el), now = look(el);
  const shown = now.outline || (part !== el && look(part).outline) || (was ? (now.shadow !== was.shadow || now.border !== was.border || now.background !== was.background || now.text !== was.text) : now.shadow !== "none");
  const doc = el.ownerDocument, win = doc.defaultView;
  const r = el.getBoundingClientRect(), ix = Math.min(4, r.width / 4), iy = Math.min(4, r.height / 4);
  const points = [[r.x + r.width / 2, r.y + r.height / 2], [r.x + ix, r.y + iy], [r.right - ix, r.y + iy], [r.x + ix, r.bottom - iy], [r.right - ix, r.bottom - iy]]
    .filter(([x, y]) => x >= 0 && y >= 0 && x < win.innerWidth && y < win.innerHeight);
  const scope = el.getRootNode();
  const hit = (x, y) => (scope.elementFromPoint ? scope.elementFromPoint(x, y) : doc.elementFromPoint(x, y));
  const covered = (x, y) => { const t = hit(x, y); return t && t !== el && !el.contains(t) && !t.contains(el); };
  const obscured = r.width < 1 || r.height < 1 || points.length === 0 || points.every(([x, y]) => covered(x, y));
  return { shown: Boolean(shown), obscured, name: `<${el.tagName.toLowerCase()}> "${(el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || el.getAttribute("name") || "").trim().slice(0, 30)}"` };
}

/* The element that holds focus. The page's active element is found first, through open shadow roots
   and same-origin frames; it may still be a host whose focus is inside it (a closed shadow root, a date
   field's parts, a video's controls) or an <iframe> of another origin. The browser's accessibility tree
   below that one element marks the real focused node, so the cost of a press does not grow with the
   page. A frame of another origin is read through its own tree when the browser allows it.
   Returns { key, objectId }, "out" when focus is on the page itself (nothing focused), or
   "opaque" when it is inside a frame this page cannot read. */
const DEEP_ACTIVE = `(() => { let e = document.activeElement;
  for (;;) {
    if (e?.shadowRoot?.activeElement) { e = e.shadowRoot.activeElement; continue; }
    let inner = null; try { inner = /^(IFRAME|OBJECT|EMBED)$/.test(e?.tagName) ? e.contentDocument?.activeElement : null; } catch {}
    if (inner && inner !== inner.ownerDocument.body) { e = inner; continue; }
    return !e || e === e.ownerDocument.body || e === e.ownerDocument.documentElement ? null : e;
  } })()`;
const focusedIn = (nodes) => nodes.filter((x) => x.backendDOMNodeId && !/WebArea$/.test(x.role?.value || "") && x.properties?.some((p) => p.name === "focused" && p.value.value)).pop();

const INNER_ACTIVE = "function () { let a = this.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a; }";

async function focusedNode(cdp) {
  const { result } = await cdp.send("Runtime.evaluate", { expression: DEEP_ACTIVE });
  if (!result.objectId) return "out";
  for (let depth = 0; depth < 10; depth++) {
    const { nodes } = await cdp.send("Accessibility.queryAXTree", { objectId: result.objectId });
    const n = focusedIn(nodes);
    if (n) {
      const { object } = await cdp.send("DOM.resolveNode", { backendNodeId: n.backendDOMNodeId });
      return { key: `ax:${n.backendDOMNodeId}`, objectId: object.objectId };
    }
    // A host the tree leaves out (an inline custom element) with focus in its closed shadow root: ask the root itself.
    const { node } = await cdp.send("DOM.describeNode", { objectId: result.objectId, depth: 1, pierce: true });
    const closed = node.shadowRoots?.find((r) => r.shadowRootType === "closed");
    if (!closed) break;
    const { object: rootObj } = await cdp.send("DOM.resolveNode", { backendNodeId: closed.backendNodeId });
    const { result: inner } = await cdp.send("Runtime.callFunctionOn", { objectId: rootObj.objectId, functionDeclaration: INNER_ACTIVE });
    if (!inner.objectId) break;
    result.objectId = inner.objectId;
  }
  const { node } = await cdp.send("DOM.describeNode", { objectId: result.objectId });
  if (!/^(IFRAME|OBJECT|EMBED)$/.test(node.nodeName)) return { key: `dom:${node.backendNodeId}`, objectId: result.objectId }; // focused but left out of the accessibility tree (aria-hidden, presentational)
  // A frame (<iframe>, <object>, <embed>) of another origin: read the frames under it, each through its own tree.
  const { frameTree } = await cdp.send("Page.getFrameTree");
  const find = (t) => (t.frame.id === node.frameId ? t : (t.childFrames || []).map(find).find(Boolean));
  const frames = [];
  (function walk(t) { if (t) { frames.push(t.frame.id); (t.childFrames || []).forEach(walk); } })(find(frameTree));
  for (const frameId of frames) {
    let tree;
    try { tree = await cdp.send("Accessibility.getFullAXTree", { frameId }); } catch { continue; }
    const f = focusedIn(tree.nodes);
    if (!f) continue;
    const { object } = await cdp.send("DOM.resolveNode", { backendNodeId: f.backendDOMNodeId });
    return { key: `${frameId}:${f.backendDOMNodeId}`, objectId: object.objectId };
  }
  return "opaque";
}

/* Escape is the standard way out of a widget that holds focus: press it, then Tab up to once round
   the stops it was circling, and see whether focus leaves them. */
async function escapes(page, cdp, cycle) {
  await page.keyboard.press("Escape");
  for (let i = 0; i < cycle.length; i++) {
    await page.keyboard.press("Tab");
    let f;
    try { f = await focusedNode(cdp); } catch { return true; } // the page changed: focus is no longer held
    if (f === "out" || f === "opaque" || !cycle.includes(f.key)) return true;
  }
  return false;
}

/* tabWalk(page, limit) — the keyboard walk both checks share. Remembers each focusable element's
   unfocused look, then presses Tab until focus comes back round to the first stop, stays on the same
   element (a trap), or the limit is reached. Each stop is the element the browser says has focus, so
   focus inside a custom element, a frame or a date field's parts is followed exactly. Focus that lands
   on the page itself (past the last control, or because the focused element was removed) is not yet
   the end: one more press must bring it back to the first stop, or the walk goes on from where it
   lands. Presses inside a frame the page cannot read are counted in `opaque`, never a trap. A loop over
   part of the page that never leaves it is a trap too, unless a dialog holds it or Escape lets focus out. A page that
   navigates or reloads while focus moves ends the walk with `navigated` (if Tab alone caused it, that
   fails WCAG 3.2.1 On Focus). Returns { focusable, stops, trapped, finished, opaque, navigated }. */
export async function tabWalk(page, limit) {
  const focusable = await page.evaluate(([lookSrc, sel]) => {
    const look = new Function(`return (${lookSrc})`)();
    window.__ids = new Map();
    window.__before = new Map([...document.querySelectorAll(sel)].map((el) => [el, look(el)]));
    return window.__before.size;
  }, [look.toString(), FOCUSABLE]);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("Page.enable");
  let navigated = false;
  cdp.on("Page.frameNavigated", (e) => { if (!e.frame.parentId) navigated = true; }); // the page itself loaded a new document
  const stops = [];
  let trapped = false, finished = false, opaque = 0, lastKey = null, outs = 0;
  try {
    for (let presses = 0; presses <= limit + opaque + outs && opaque <= limit && outs <= limit; presses++) {
      await page.keyboard.press("Tab");
      let f;
      try { f = await focusedNode(cdp); } catch { f = null; }
      if (navigated) break;
      if (!f) { opaque++; if (lastKey !== "out") lastKey = null; continue; } // the focused element could not be read
      if (f === "opaque") { opaque++; if (lastKey !== "out") lastKey = null; continue; } // an unreadable frame between two landings on the page still counts as leaving it
      if (f === "out") {
        if (lastKey === "out") { finished = stops.length > 0 || focusable === 0; break; } // out twice running: round the whole page, or a page with nothing to reach
        lastKey = "out"; outs++;
        continue;
      }
      if (f.key === lastKey) { trapped = !(await escapes(page, cdp, [f.key])); break; }
      if (stops.some((s) => s.key === f.key)) {
        // Back on a stop already walked. Round the whole page passes through the page itself (past the
        // last control) first; a cycle that never left is a trap (WCAG 2.1.2), unless a dialog holds it
        // (its own controls close it) or Escape lets focus out. Either way it is never round the whole page.
        if (outs) { finished = f.key === stops[0].key; break; }
        const { result: m } = await cdp.send("Runtime.callFunctionOn", { objectId: f.objectId, functionDeclaration: "function () { return !!this.closest?.('dialog, [role=dialog], [role=alertdialog], [aria-modal=true]'); }", returnByValue: true });
        const cycle = stops.slice(stops.findIndex((s) => s.key === f.key)).map((s) => s.key);
        if (!m?.value) trapped = !(await escapes(page, cdp, cycle));
        break;
      }
      lastKey = f.key;
      const { result, exceptionDetails } = await cdp.send("Runtime.callFunctionOn", { objectId: f.objectId, functionDeclaration: stopOn.toString(), arguments: [{ value: look.toString() }], returnByValue: true });
      if (exceptionDetails || !result.value) { opaque++; continue; }
      if (result.value.gone) continue;
      stops.push({ key: f.key, ...result.value });
      if (stops.length >= limit) break;
    }
  } finally { await cdp.detach().catch(() => {}); }
  return { focusable, stops, trapped, finished, opaque, navigated };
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
      if (walk.navigated) add("focus", width, `the page navigated or reloaded while Tab moved focus after ${walk.stops.length} stop(s); moving focus must never change the page (WCAG 3.2.1)`);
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
