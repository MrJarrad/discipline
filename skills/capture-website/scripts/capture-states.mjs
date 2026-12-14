#!/usr/bin/env node
// Design-reference capture, interactive states (DISC-516): opens every kind of control and records each state.
// Why. capture.mjs shoots the page at rest and capture-motion.mjs hovers twelve links only to time animations, so a
// capture never opened a dropdown, menu or popover, never focused anything and never saw a selected, filled or loading
// state. Tally's Umami walk (14 Dec 2026) then missed what those states show: Jarrad: "screenshot from umami reveals a
// lot more useful information".
// What it records, per kind of control (select, menu, dialog, disclosure, tabs, toggle, input, button, link; one to
// three of each, by class), in each viewport:
//   rest · hover (desktop) · focus (from the keyboard: whether :focus-visible shows, and what it paints)
//   open (select, menu, dialog, disclosure): the panel, its role, items, an item hovered, the selected item
//   selected (tabs, toggles): another one picked · filled (inputs): typed into, then cleared
//   tooltip: a role=tooltip that hovering or focusing shows
// And the data marks that respond (a chart node, bar or segment, a row: anything not a control with a click or hover
// handler, or a pointer cursor inside an svg), up to two of each kind: rest, hover and picked, each a screenshot of
// the chart or list around it plus what newly showed (a tooltip, a detail view). Umami's journey draws its paths only
// once a node is picked (DISC-516, the Tally re-walk of 14 Dec): a capture at rest shows columns of nodes and no lines.
// Each state is a clipped screenshot plus what changed in paint (background, colour, border, shadow, outline, ...),
// and the open panel's and the page's insets (hooks/scripts/lib/inset-lib.mjs: how far content sits from each box's
// edge, in the site's own spacing steps). Then the first paint on a throttled network: loading frames (skeletons,
// spinners). Empty states need data the script cannot make: listed as unobserved, for the walk to open by hand.
//   node capture-states.mjs <url> <out-dir> [--viewport desktop|mobile] [--profile <dir> [--headed]]
// --profile runs in a browser profile kept on disk, so a product's signed-in screens can be captured after signing in
// to it once (--headed, PRODUCT-WALK.md § 3). Writes <out-dir>/states.json and <out-dir>/states/*.png.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readInsetsInPage, insetFindings, measureNativeArrows } from "../../../hooks/scripts/lib/inset-lib.mjs";

export const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844, isMobile: true, hasTouch: true },
];
export const PER_KIND = 3, MAX_CONTROLS = 120, MARKS_PER_KIND = 2, MAX_MARKS = 12;

/** Installed before the page's own scripts: which elements were given click or hover listeners. */
export function trackHandlersInPage() {
  const add = EventTarget.prototype.addEventListener, seen = new WeakSet();
  EventTarget.prototype.addEventListener = function (type, ...rest) {
    if (this instanceof Element && /^(click|pointerdown|mousedown|mouseenter|mouseover|pointerenter|pointerover)$/.test(type)) seen.add(this);
    return add.call(this, type, ...rest);
  };
  Object.defineProperty(window, "__capHandlers", { value: seen });
}

/* In the page: data marks, elements that respond but are not controls, tagged for Node. */
function tagMarksInPage({ perKind, max }) {
  window.__capMarksSkipped = 0;
  const CONTROL = "a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=switch],[role=checkbox],[role=radio],[role=combobox],[aria-haspopup]";
  const handled = (el) => {
    if (window.__capHandlers?.has(el)) return true;
    const k = Object.keys(el).find((x) => x.startsWith("__reactProps$"));
    const p = k && el[k];
    return !!(p && (p.onClick || p.onMouseEnter || p.onMouseOver || p.onPointerEnter || p.onPointerDown || p.onMouseDown));
  };
  const seen = new Map(), out = [];
  for (const el of document.querySelectorAll("body *")) {
    if (el.matches(CONTROL) || el.closest(CONTROL)) continue;
    const inSvg = !!el.closest("svg") && el.tagName.toLowerCase() !== "svg";
    if (!(handled(el) || (inSvg && getComputedStyle(el).cursor === "pointer") || el.matches("[role=row][tabindex],tr[tabindex]"))) continue;
    if (Object.keys(el).some((k) => k.startsWith("__reactContainer$")) || el === document.body) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.width * r.height > innerWidth * innerHeight * 0.3 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    // Named as a person would call it: a chart's shapes, a table's rows, a list's items, else a node (Umami's
    // journey draws its nodes as HTML boxes); the classes only split one kind from another.
    const tag = el.tagName.toLowerCase();
    const word = inSvg ? `${tag} in a chart` : el.matches("tr,[role=row]") ? "row" : el.matches("li,[role=listitem],[role=option]") ? "list item" : "node";
    const kind = `${word}|${String(el.getAttribute("class") || "").split(/\s+/).sort().join(".")}`;
    if (out.length >= max || (seen.get(kind) ?? 0) >= perKind || ([...seen.keys()].length >= max / perKind && !seen.has(kind))) { window.__capMarksSkipped = (window.__capMarksSkipped ?? 0) + 1; continue; }
    seen.set(kind, (seen.get(kind) ?? 0) + 1);
    const id = "m" + String(out.length + 1).padStart(2, "0");
    el.setAttribute("data-capture-mark", id);
    const holder = el.closest("svg")?.parentElement ?? el.closest("table,[role=table],[role=grid],ul,ol") ?? el.parentElement;
    holder.setAttribute("data-capture-around", `${holder.getAttribute("data-capture-around") ?? ""} ${id}`.trim());
    out.push({ id, kind: kind.split("|")[0], label: (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40) });
  }
  return out;
}
export const OPENS = new Set(["select", "menu", "dialog", "disclosure"]);
export const PAINT = ["backgroundColor", "color", "borderTopColor", "borderBottomColor", "boxShadow", "outlineStyle", "outlineColor", "outlineWidth", "textDecorationLine", "opacity", "transform"];

export function parseArgs(argv) {
  const o = { pos: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => argv[++i];
    if (a === "--viewport") o.only = v();
    else if (a === "--profile") o.profile = v();
    else if (a === "--headed") o.headed = true;
    else o.pos.push(a);
  }
  [o.url, o.out] = o.pos;
  return o;
}

/** What changed in paint between two style reads: { prop: [from, to] }. */
export function paintDelta(a, b) {
  const out = {};
  for (const k of PAINT) if (a?.[k] !== b?.[k]) out[k] = [a?.[k], b?.[k]];
  return out;
}

/* In the page: the controls, one to three per kind, each tagged so Node can find it again. */
function tagControlsInPage({ perKind, max }) {
  const kindOf = (el) => {
    const pop = el.getAttribute("aria-haspopup"), role = el.getAttribute("role"), tag = el.tagName;
    if (tag === "SELECT" || role === "combobox" || pop === "listbox") return "select";
    if (pop === "menu" || pop === "true") return "menu";
    if (pop === "dialog") return "dialog";
    if (tag === "SUMMARY" || (el.hasAttribute("aria-expanded") && el.hasAttribute("aria-controls"))) return "disclosure";
    if (role === "tab") return "tabs";
    if (role === "switch" || el.hasAttribute("aria-pressed") || (tag === "INPUT" && /checkbox|radio/.test(el.type)) || role === "checkbox" || role === "radio") return "toggle";
    if ((tag === "INPUT" && !/hidden|submit|button|reset|image|file|range|color/.test(el.type)) || tag === "TEXTAREA") return "input";
    if (tag === "BUTTON" || role === "button" || (tag === "INPUT" && /submit|button/.test(el.type))) return "button";
    if (tag === "A" && el.hasAttribute("href")) return "link";
    return null;
  };
  const seen = new Map(), sig = new Set(), out = [], skipped = {};
  for (const el of document.querySelectorAll("a[href],button,input,select,textarea,summary,[role],[aria-haspopup],[aria-expanded],[aria-pressed]")) {
    if (out.length >= max) { skipped.overMax = (skipped.overMax ?? 0) + 1; continue; }
    const kind = kindOf(el);
    if (!kind || el.matches(":disabled,[aria-disabled=true]")) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const s = kind + "|" + String(el.getAttribute("class") || "").split(/\s+/).sort().join(".");
    // Every select, menu, dialog and disclosure is opened (each can hide its own panel); of the rest, one per class
    // and up to perKind of a kind. What the caps leave is counted, never silently dropped.
    const opens = ["select", "menu", "dialog", "disclosure"].includes(kind);
    if (!opens && (sig.has(s) || (seen.get(kind) ?? 0) >= perKind)) { const k = sig.has(s) ? "sameClass" : kind; skipped[k] = (skipped[k] ?? 0) + 1; continue; }
    sig.add(s); seen.set(kind, (seen.get(kind) ?? 0) + 1);
    const id = String(out.length + 1).padStart(2, "0");
    el.setAttribute("data-capture-state", id);
    out.push({ id, kind, tag: el.tagName.toLowerCase(), role: el.getAttribute("role"), label: (el.getAttribute("aria-label") || el.innerText || el.value || el.placeholder || el.getAttribute("title") || "").replace(/\s+/g, " ").trim().slice(0, 40) });
  }
  window.__capSkipped = skipped;
  return out;
}

const readPaint = (el, props) => { const cs = getComputedStyle(el); return Object.fromEntries(props.map((p) => [p, cs[p]])); };
const markBefore = () => { window.__capBefore = new WeakSet([...document.querySelectorAll("body *")].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))); };
/** What a press newly showed: its outermost new elements tagged, the panel described. */
const markOpened = () => {
  document.querySelectorAll("[data-capture-open]").forEach((e) => e.removeAttribute("data-capture-open"));
  const fresh = [...document.querySelectorAll("body *")].filter((e) => !window.__capBefore.has(e) && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width >= 1);
  // A full-screen layer a popup lays behind itself (to catch the click away) is not the panel.
  // Nor are focus guards (1 px), nor what lazy-loads off screen while the panel opens.
  const small = (e) => { const r = e.getBoundingClientRect(); return r.width >= 4 && r.height >= 4 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && r.width * r.height < innerWidth * innerHeight * 0.8; };
  const set = new Set(fresh), tops = fresh.filter((e) => !set.has(e.parentElement) && small(e));
  tops.forEach((e) => e.setAttribute("data-capture-open", ""));
  if (!tops.length) return null;
  const rs = tops.map((e) => e.getBoundingClientRect());
  const rect = { x: Math.min(...rs.map((r) => r.left)), y: Math.min(...rs.map((r) => r.top)) };
  rect.w = Math.max(...rs.map((r) => r.right)) - rect.x; rect.h = Math.max(...rs.map((r) => r.bottom)) - rect.y;
  const ROLES = "[role=listbox],[role=menu],[role=dialog],[role=alertdialog],[role=tooltip],[role=region]";
  const panel = tops.map((e) => (e.matches(ROLES) ? e : e.querySelector(ROLES))).find(Boolean) ?? tops[0];
  const items = [...document.querySelectorAll("[data-capture-open] [role=option],[data-capture-open] [role^=menuitem],[data-capture-open][role=option],[data-capture-open] li,[data-capture-open] a,[data-capture-open] button")].slice(0, 30);
  const sel = items.find((i) => i.matches("[aria-selected=true],[aria-checked=true],[data-state=checked],[aria-current]"));
  return { role: panel.getAttribute("role"), label: (panel.getAttribute("aria-label") || "").slice(0, 40), text: (panel.innerText || panel.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80), rect: Object.fromEntries(Object.entries(rect).map(([k, v]) => [k, Math.round(v)])), items: items.map((i) => (i.innerText || i.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 32)).filter(Boolean), selected: sel ? (sel.innerText || "").trim().slice(0, 32) : null };
};

async function shoot(page, file, rect, vp) {
  const pad = 24, x = Math.max(0, rect.x - pad), y = Math.max(0, rect.y - pad);
  const clip = { x, y, width: Math.max(8, Math.min(vp.width - x, rect.w + pad * 2)), height: Math.max(8, Math.min(vp.height - y, rect.h + pad * 2)) };
  await page.screenshot({ path: file, clip }).catch(() => page.screenshot({ path: file }));
  return file;
}

/** An app paints after load: wait for the network to go quiet and any spinner or skeleton to go (15 s at most). */
const BUSY = "[aria-busy=true],[class*=skeleton],[class*=Skeleton],[class*=spinner],[class*=loading],[role=progressbar]";
async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.waitForFunction((sel) => ![...document.querySelectorAll(sel)].some((e) => e.checkVisibility()), BUSY, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(600);
}

async function captureViewport(browserOrCtx, url, out, vp, persistent) {
  const context = persistent ?? await browserOrCtx.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
  await context.addInitScript(trackHandlersInPage).catch(() => {});
  const page = persistent ? (persistent.pages()[0] ?? await persistent.newPage()) : await context.newPage();
  if (persistent) await page.setViewportSize({ width: vp.width, height: vp.height });
  const shotDir = join(out, "states");
  const file = (id, kind, state) => join(shotDir, `${vp.name}-${id}-${kind}-${state}.png`);
  const rel = (f) => f.slice(out.length + 1);
  const result = { viewport: vp.name, controls: [], unobserved: [] };

  // Loading: the first paint on a slow network, before anything settles.
  const cdp = await context.newCDPSession(page).catch(() => null);
  if (cdp) await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: 50000, uploadThroughput: 20000 }).catch(() => {});
  const frames = [];
  const nav = page.goto(url, { waitUntil: "load", timeout: 90000 }).catch(() => null);
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(500);
    const f = join(shotDir, `${vp.name}-loading-${i}.png`);
    if (await page.screenshot({ path: f }).then(() => true, () => false)) {
      const busy = await page.evaluate((sel) => [...document.querySelectorAll(sel)].some((e) => e.checkVisibility()), BUSY).catch(() => false);
      frames.push({ shot: rel(f), at: (i + 1) * 500, busy });
    }
  }
  await nav;
  if (cdp) await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }).catch(() => {});
  result.loading = { frames, sawLoadingState: frames.some((f) => f.busy) };
  if (!result.loading.sawLoadingState) result.unobserved.push({ state: "loading", why: "no skeleton, spinner or aria-busy in the first 3 s on a slow network" });
  await page.goto(url, { waitUntil: "load", timeout: 60000 });
  await settle(page);
  const home = page.url();
  result.pageInsets = insetFindings(await measureNativeArrows(page, await page.evaluate(readInsetsInPage, {}))).map((f) => f.detail);

  const controls = await page.evaluate(tagControlsInPage, { perKind: PER_KIND, max: MAX_CONTROLS });
  const skipped = await page.evaluate(() => window.__capSkipped ?? {});
  for (const [kind, n] of Object.entries(skipped)) result.unobserved.push(kind === "sameClass" ? { state: `${n} more controls`, why: "each shares its classes with one walked, so its states are those" } : kind === "overMax" ? { state: `${n} more controls`, why: `past the ${MAX_CONTROLS}-control cap: walk this page in parts` } : { state: `${n} more ${kind} controls`, why: `${PER_KIND} ${kind} kinds were walked` });
  for (const c of controls) {
    const entry = { ...c, states: {} };
    result.controls.push(entry);
    try {
      // A control an earlier one replaced (a tab swaps the table under it): reload, tag again, find it by id.
      let h = page.url().split("#")[0] === home.split("#")[0] ? await page.$(`[data-capture-state="${c.id}"]`) : null;
      if (!h) { await page.goto(home, { waitUntil: "load" }); await settle(page); await page.evaluate(tagControlsInPage, { perKind: PER_KIND, max: MAX_CONTROLS }); h = await page.$(`[data-capture-state="${c.id}"]`); }
      if (!h) { entry.unwalked = "not found again after reloading the page"; continue; }
      await h.scrollIntoViewIfNeeded().catch(() => {});
      await page.mouse.move(2, 2);
      await page.waitForTimeout(150);
      const box = async () => { const b = await h.boundingBox(); return b && { x: b.x, y: b.y, w: b.width, h: b.height }; };
      const rest = await h.evaluate(readPaint, PAINT);
      entry.states.rest = { shot: rel(await shoot(page, file(c.id, c.kind, "rest"), await box(), vp)) };
      const tipCheck = async () => page.evaluate(() => { const t = [...document.querySelectorAll("[role=tooltip]")].find((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })); return t ? (t.innerText || "").trim().slice(0, 60) : null; });
      if (!vp.hasTouch) {
        await h.hover({ timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(400);
        entry.states.hover = { shot: rel(await shoot(page, file(c.id, c.kind, "hover"), await box(), vp)), changed: paintDelta(rest, await h.evaluate(readPaint, PAINT)) };
        const tip = await tipCheck();
        if (tip) entry.states.tooltip = { text: tip, on: "hover", shot: rel(await shoot(page, file(c.id, c.kind, "tooltip"), await box(), vp)) };
        await page.mouse.move(2, 2);
      }
      // Focus from the keyboard: a key press first, so the browser treats the focus as keyboard focus.
      await page.keyboard.press("Shift");
      await h.focus().catch(() => {});
      await page.waitForTimeout(200);
      entry.states.focus = { shot: rel(await shoot(page, file(c.id, c.kind, "focus"), await box(), vp)), focusVisible: await h.evaluate((el) => el.matches(":focus-visible")), changed: paintDelta(rest, await h.evaluate(readPaint, PAINT)) };
      if (!entry.states.tooltip) { const tip = await tipCheck(); if (tip) entry.states.tooltip = { text: tip, on: "focus" }; }
      await h.evaluate((el) => el.blur());
      if (OPENS.has(c.kind) && c.tag !== "select") {
        await page.evaluate(markBefore);
        await h.click({ timeout: 3000 });
        await page.waitForTimeout(600);
        if (page.url().split("#")[0] !== home.split("#")[0]) { entry.states.open = { navigated: page.url() }; continue; }
        const panel = await page.evaluate(markOpened);
        if (!panel) entry.states.open = { opened: false };
        else {
          const r = panel.rect, b = await box();
          const union = b ? { x: Math.min(r.x, b.x), y: Math.min(r.y, b.y), w: Math.max(r.x + r.w, b.x + b.w) - Math.min(r.x, b.x), h: Math.max(r.y + r.h, b.y + b.h) - Math.min(r.y, b.y) } : r;
          entry.states.open = { ...panel, shot: rel(await shoot(page, file(c.id, c.kind, "open"), union, vp)), insets: insetFindings(await measureNativeArrows(page, await page.evaluate(readInsetsInPage, { within: "[data-capture-open]" }))).map((f) => f.detail) };
          const item = await page.$("[data-capture-open] [role=option], [data-capture-open] [role^=menuitem], [data-capture-open][role=option]");
          if (item && !vp.hasTouch) {
            await item.hover({ timeout: 2000 }).catch(() => {});
            await page.waitForTimeout(250);
            entry.states.itemHover = { shot: rel(await shoot(page, file(c.id, c.kind, "item-hover"), union, vp)) };
          }
        }
        await page.keyboard.press("Escape");
        await page.waitForTimeout(400);
        if (await page.evaluate(() => [...document.querySelectorAll("[data-capture-open]")].some((e) => e.checkVisibility()))) await page.goto(home, { waitUntil: "load" });
      } else if (c.tag === "select") {
        entry.states.open = { native: true, items: await h.evaluate((el) => [...el.options].map((o) => o.text.trim()).slice(0, 30)), selected: await h.evaluate((el) => el.selectedOptions[0]?.text.trim() ?? null) };
      } else if (c.kind === "tabs" || c.kind === "toggle") {
        // Selected: pick another of the group (a tab not selected, or this toggle flipped), shoot, flip back.
        const target = c.kind === "tabs" ? await page.evaluateHandle((el) => [...(el.closest("[role=tablist]") ?? el.parentElement).querySelectorAll("[role=tab]")].find((t) => t.getAttribute("aria-selected") !== "true") ?? null, h) : h;
        const t = target.asElement?.() ?? target;
        if (t) {
          await t.click({ timeout: 2000 }).catch(() => {});
          await page.waitForTimeout(400);
          const group = await h.evaluate((el) => { const g = el.closest("[role=tablist],[role=radiogroup],[role=group]") ?? el; const r = g.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
          entry.states.selected = { shot: rel(await shoot(page, file(c.id, c.kind, "selected"), group, vp)), changed: paintDelta(rest, await h.evaluate(readPaint, PAINT)) };
          if (c.kind === "toggle") await h.click({ timeout: 2000 }).catch(() => {});
        }
      } else if (c.kind === "input") {
        await h.fill("Sample").catch(() => {});
        entry.states.filled = { shot: rel(await shoot(page, file(c.id, c.kind, "filled"), await box(), vp)) };
        await h.fill("").catch(() => {});
      }
    } catch (e) {
      entry.unwalked = String(e.message).split("\n")[0].slice(0, 160);
    }
  }
  // Data marks: rest, hover and picked, shot with the chart or list around them.
  await page.goto(home, { waitUntil: "load" }); await settle(page);
  result.marks = [];
  const marks = await page.evaluate(tagMarksInPage, { perKind: MARKS_PER_KIND, max: MAX_MARKS });
  for (const m of marks) {
    const entry = { ...m, states: {} };
    result.marks.push(entry);
    try {
      let h = await page.$(`[data-capture-mark="${m.id}"]`);
      if (!h) { await page.goto(home, { waitUntil: "load" }); await settle(page); await page.evaluate(tagMarksInPage, { perKind: MARKS_PER_KIND, max: MAX_MARKS }); h = await page.$(`[data-capture-mark="${m.id}"]`); }
      if (!h) { entry.unwalked = "not found again after reloading the page"; continue; }
      await h.scrollIntoViewIfNeeded().catch(() => {});
      const around = async () => page.evaluate((id) => { const e = document.querySelector(`[data-capture-around~="${id}"]`); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, m.id);
      await page.mouse.move(2, 2); await page.waitForTimeout(200);
      entry.states.rest = { shot: rel(await shoot(page, file(m.id, "mark", "rest"), await around(), vp)) };
      await page.evaluate(markBefore);
      if (!vp.hasTouch) {
        await h.hover({ timeout: 2000, force: true }).catch(() => {});
        await page.waitForTimeout(400);
        const shown = await page.evaluate(markOpened);
        entry.states.hover = { shot: rel(await shoot(page, file(m.id, "mark", "hover"), await around(), vp)), showed: shown && { role: shown.role, text: shown.text, items: shown.items.slice(0, 6) } };
      }
      await page.evaluate(markBefore);
      const before = await page.evaluate(marksDrawn, m.id);
      await h.click({ timeout: 2000, force: true }).catch(() => {});
      await page.waitForTimeout(600);
      if (page.url().split("#")[0] !== home.split("#")[0]) { entry.states.picked = { navigated: page.url() }; await page.goto(home, { waitUntil: "load" }); continue; }
      const shown = await page.evaluate(markOpened);
      const where = shown && shown.rect.w * shown.rect.h > 0 ? shown.rect : await around();
      const after = await page.evaluate(marksDrawn, m.id);
      entry.states.picked = { shot: rel(await shoot(page, file(m.id, "mark", "picked"), where, vp)), around: rel(await shoot(page, file(m.id, "mark", "picked-around"), await around(), vp)), showed: shown && { role: shown.role, text: shown.text, items: shown.items.slice(0, 6) }, drew: drawnDelta(before, after) };
      await page.keyboard.press("Escape"); await page.waitForTimeout(300);
    } catch (e) { entry.unwalked = String(e.message).split("\n")[0].slice(0, 160); }
  }
  const marksSkipped = await page.evaluate(() => window.__capMarksSkipped ?? 0);
  if (marksSkipped) result.unobserved.push({ state: `${marksSkipped} more data marks`, why: `each repeats a kind walked (${MARKS_PER_KIND} of each, ${MAX_MARKS} in all), so its states are those` });
  if (!marks.length) result.unobserved.push({ state: "data marks", why: "no chart node, bar or row with a click or hover of its own on this page" });
  result.unobserved.push({ state: "empty", why: "an empty list, table or chart needs a record with no data: open it by hand on test data (PRODUCT-WALK.md § 2)" });
  if (!persistent) await context.close();
  return result;
}

export async function captureStates({ url, out, only, profile, headed, require: req = createRequire(join(process.cwd(), "x")) }) {
  const { chromium } = req("playwright");
  mkdirSync(join(out, "states"), { recursive: true });
  const viewports = VIEWPORTS.filter((v) => !only || v.name === only);
  const results = [];
  if (profile) {
    const ctx = await chromium.launchPersistentContext(profile, { headless: !headed, viewport: { width: viewports[0].width, height: viewports[0].height } });
    try { for (const vp of viewports) results.push(await captureViewport(null, url, out, { ...vp, isMobile: false, hasTouch: false }, ctx)); } finally { await ctx.close(); }
  } else {
    const browser = await chromium.launch();
    try { for (const vp of viewports) results.push(await captureViewport(browser, url, out, vp)); } finally { await browser.close(); }
  }
  const doc = { url, at: new Date().toISOString(), script: "capture-states.mjs", viewports: results };
  writeFileSync(join(out, "states.json"), JSON.stringify(doc, null, 2));
  return doc;
}

/** The kinds a states.json walked, for the Calls (one row per kind's states). */
export const kindsIn = (doc) => [...new Set(doc.viewports.flatMap((v) => v.controls.map((c) => c.kind)))].sort();
/** In the page: each visible shape and element in the chart or list around a mark, keyed by its place in the tree
    with its class and style, so a pick that draws lines (Umami's journey) or restyles nodes shows in numbers. */
function marksDrawn(id) {
  const root = document.querySelector(`[data-capture-around~="${id}"]`);
  if (!root) return null;
  const out = {};
  const walk = (el, path) => {
    [...el.children].forEach((c, i) => {
      const p = `${path}/${c.tagName}${i}`, r = c.getBoundingClientRect(), cs = getComputedStyle(c);
      if (r.width + r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && +cs.opacity > 0) out[p] = `${c.getAttribute("class") ?? ""}|${c.getAttribute("style") ?? ""}|${c.getAttribute("d") ?? ""}`;
      walk(c, p);
    });
  };
  walk(root, "");
  return out;
}

/** How a pick changed the chart: elements that appeared, went, or changed class, style or path. Pure, for tests. */
export function drawnDelta(before, after) {
  if (!before || !after) return null;
  let added = 0, removed = 0, restyled = 0;
  for (const k of Object.keys(after)) if (!(k in before)) added++; else if (before[k] !== after[k]) restyled++;
  for (const k of Object.keys(before)) if (!(k in after)) removed++;
  return { added, removed, restyled };
}

/** The kinds of data mark it picked ("circle in a chart", "row", "list item", "node"), each also a Calls row. */
export const markKindsIn = (doc) => [...new Set(doc.viewports.flatMap((v) => (v.marks ?? []).map((m) => m.kind)))].sort();

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const o = parseArgs(process.argv.slice(2));
  if (!o.url || !o.out) { console.error("Usage: node capture-states.mjs <url> <out-dir> [--viewport desktop|mobile] [--profile <dir> [--headed]]"); process.exit(2); }
  const doc = await captureStates(o);
  const n = doc.viewports.reduce((a, v) => a + v.controls.length, 0);
  const opened = doc.viewports.flatMap((v) => v.controls.filter((c) => c.states.open?.shot).map((c) => `${v.viewport} ${c.kind} "${c.label}"`));
  console.log(`capture-states: ${n} control(s) in ${doc.viewports.length} viewport(s), kinds ${kindsIn(doc).join(", ")}; opened ${opened.length}${opened.length ? `: ${opened.join("; ")}` : ""}. ${join(o.out, "states.json")}`);
  for (const v of doc.viewports) for (const u of v.unobserved) console.log(`  unobserved (${v.viewport}): ${u.state}: ${u.why}`);
}
