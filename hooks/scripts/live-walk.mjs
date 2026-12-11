#!/usr/bin/env node
// live-walk — the walk before any UI preview link reaches the operator (DISC-471; ruling
// 2026-10-18-live-walk-before-look-links, rewritten 11 Dec 2026).
// Why. The old walk was prose: drive the preview with real gestures and check "each item of the round". It
// looked only where the change was, on one viewport, in one state, judged by the agent that built it, and only
// for interactive or motion work. In one week Jarrad then found, on links that had "passed": a tappable element
// with no pointer cursor, a header that vanished after a hover change, a footer fix checked on mobile when he
// meant desktop, a board that landed off-centre after a fix, and a bandit entering with Time Circuits off.
// What it does. Drives the preview AND a base (the link he last approved for this work, else main's preview) the
// same way, in desktop and mobile, in every combination of the states named with --state, through the same
// stops: load, pointer over every control, scroll down with a trackpad stream to the middle and the bottom,
// mouse notches back to the top. At every stop it records every landmark, heading, media element, control and
// named element, then reports, without being told where to look:
//   cursor    a control (link, button, role, onClick handler) without a pointer cursor
//   overflow  the page scrolls sideways
//   error     an uncaught page error
//   vanished  shown on the base, not shown on the preview (the header, a footer at one width)
//   appeared  shown on the preview, not on the base (an entrance in the wrong state)
//   moved     shown on both, in a different place (a landing off-centre); elements that shift together are one finding
//   resized   shown on both, a different size; what sits inside it is still checked for moves
//   (stacking: a pinned or landmark element another layer paints over counts as not shown)
//   drawn     a canvas paints differently from the base (WebGL scenes the DOM cannot see), live cells masked
// Each finding has a stable id. Fix it, or, when it is the change the link is for, pass its id to --intended
// and name it in the link's Check list. The result is written where every session of the project reads it, and
// `preview-link-gate` refuses a stamped preview link until a walk of the commit it serves has nothing unaccounted.
//   node live-walk.mjs --url <preview link> [--base <url>] [--state name=on,off]... [--intended id,id] [--out dir]
//   node live-walk.mjs --verify --url <preview link>      (the send gate's question: walked, nothing unaccounted?)
// Exit 0 nothing unaccounted · 1 findings to fix or mark intended · 3 could not load or read.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { decodePng } from "./lib/png-lib.mjs";
import { chromiumLaunchOptions } from "./lib/browser-launch.mjs";

export const EXIT = { OK: 0, FINDINGS: 1, UNREADABLE: 3 };
export const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844, isMobile: true, hasTouch: true },
];
export const MOVE_PX = 4; // a shift smaller than this is sub-pixel layout noise
/** A control's cursor says it can be pressed: the hand, a drag or zoom affordance, or a designed cursor image. */
export const POINTERS = /^(pointer|grab|grabbing|zoom-in|zoom-out|url\()/;
const GRID = { cols: 16, rows: 10 }, CELL_DIFF = 14; // drawn content: a cell differs when its mean channel delta passes this
const MAX_HOVERS = 40, GESTURE_MS = 8000;
const T0 = Date.now();
const log = (m) => { if (process.env.LIVE_WALK_DEBUG) console.error(`[${((Date.now() - T0) / 1000).toFixed(1)}s] ${m}`); };

const BRANCH_PREVIEW = /^preview-[a-z0-9-]+-jhd-preview-staging\.jh-229\.workers\.dev$/;
const host = (url) => { try { return new URL(url).hostname; } catch { return ""; } };
/** A stamped branch preview must be walked before its link goes out. Main's own preview (preview.jarrad.design)
    is not: it is the base every branch walk compares with, and each change in it was walked as a branch. */
export const walkRequired = (url) => BRANCH_PREVIEW.test(host(url));
/** The main-branch preview a stamped preview is compared with when no --base is given. */
export const defaultBase = (url) => (walkRequired(url) ? "https://preview.jarrad.design" : null);

/** --state "time-circuits=on,off" ... → every combination, as query params ({} when none). */
export function stateCombos(specs = []) {
  let combos = [{}];
  for (const spec of specs) {
    const [name, vals] = String(spec).split("=");
    const values = (vals ?? "").split(",").map((v) => v.trim()).filter(Boolean);
    if (!name || !values.length) throw new Error(`--state ${spec}: write it as name=value,value (e.g. time-circuits=on,off)`);
    combos = combos.flatMap((c) => values.map((v) => ({ ...c, [name]: v })));
  }
  return combos;
}
export const stateLabel = (s) => Object.entries(s).map(([k, v]) => `${k}=${v}`).join("&") || "default";

/** The URL a side loads: its own origin (and path, when the base names one), the preview's path and query, the state. */
export function sideUrl(previewUrl, sideOrigin, state) {
  const p = new URL(previewUrl), s = new URL(sideOrigin);
  const u = new URL(s.pathname !== "/" ? s.href : p.pathname + p.search, s.origin);
  for (const [k, v] of Object.entries(state)) u.searchParams.set(k, v);
  return u.href;
}

/** Stable across runs: the same problem in the same viewport and state keeps its id, at whichever stops it shows. */
export const findingId = (f) => createHash("sha1").update([f.kind, f.viewport, f.state, f.key].join("|")).digest("hex").slice(0, 8);

/** One finding per problem: the same kind, element, viewport and state seen at several stops is one row naming them. */
export function foldStops(findings) {
  const rows = new Map();
  for (const { touch, ...f } of findings) {
    const k = [f.kind, f.viewport, f.state, f.key].join("|");
    const had = rows.get(k);
    if (had) { if (!had.stops.includes(f.stop)) had.stops.push(f.stop); }
    else rows.set(k, { ...f, stops: [f.stop] });
  }
  return [...rows.values()].map(({ stops, ...f }) => ({ ...f, stop: stops.join(", ") }));
}

/* ---- what a stop records (installed in the page before its own scripts run) ---- */
function installInPage() {
  const clickListeners = new WeakSet(), hoverCursor = new WeakMap();
  const add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, ...rest) {
    if (this instanceof Element && /^(click|pointerdown|pointerup|mousedown|mouseup)$/.test(type)) clickListeners.add(this);
    return add.call(this, type, ...rest);
  };
  const SIG = "header,nav,main,footer,aside,dialog,[role=banner],[role=navigation],[role=contentinfo],[role=dialog],h1,h2,h3,img,video,canvas,picture,svg[aria-label],button,a[href],[role=button],[role=link],[role=tab],[role=menuitem],[role=switch],[role=checkbox],summary,select,input,textarea,label,[onclick],[data-name],[data-testid],[id],[aria-label]";
  const CONTROL = "a[href],button,[role=button],[role=link],[role=tab],[role=menuitem],[role=switch],[role=checkbox],summary,select,label[for],input[type=checkbox],input[type=radio],input[type=submit],input[type=button],[onclick]";
  const LANDMARK = "header,nav,main,footer,aside,dialog,[role=banner],[role=navigation],[role=contentinfo],[role=dialog]";
  const handler = (el) => {
    if (el === document.body || el === document.documentElement) return false;
    if (Object.keys(el).some((k) => k.startsWith("__reactContainer$")) || el._reactRootContainer) return false;
    const k = Object.keys(el).find((x) => x.startsWith("__reactProps$"));
    const p = k && el[k];
    if (p && (p.onClick || p.onPointerDown || p.onPointerUp || p.onMouseDown || p.onMouseUp)) return true;
    return clickListeners.has(el);
  };
  const isControl = (el) => {
    if (el.matches(":disabled,[aria-disabled=true]")) return false;
    if (!(el.matches(CONTROL) || handler(el))) return false;
    const r = el.getBoundingClientRect();
    return r.width * r.height < innerWidth * innerHeight * 0.9; // a full-screen click-to-close layer is not a control
  };
  const candidates = () => {
    const els = [...document.querySelectorAll(SIG)];
    for (const el of document.querySelectorAll("div,span,li,section,article,figure,p,img")) if (handler(el)) els.push(el);
    return [...new Set(els)].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).slice(0, 1500);
  };
  /** Controls on screen now, in reading order: the hover sweep's targets. */
  const controls = () => candidates().filter((el) => { if (!isControl(el)) return false; const r = el.getBoundingClientRect(); return r.width >= 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; });
  const snapshot = () => {
  const vw = innerWidth, vh = innerHeight;
  const uniq = candidates();
  const pinned = (el) => { for (let e = el; e && e !== document.documentElement; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === "fixed" || p === "sticky") return true; } return false; };
  const shownStyle = (el) => {
    let op = 1;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.contentVisibility === "hidden") return 0;
      op *= +cs.opacity;
    }
    return op;
  };
  const text = (el) => (el.matches("a,button,h1,h2,h3,label,summary,[role=button],[role=link],[role=tab]") ? (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 32) : "");
  const src = (el) => {
    let s = el.currentSrc || el.getAttribute("src") || "";
    try { const u = new URL(s, location.href); if (u.pathname.endsWith("/_next/image")) s = u.searchParams.get("url") || s; } catch {}
    return s ? s.split("?")[0].split("/").pop().slice(0, 40) : "";
  };
  const ownKey = (el) => [el.tagName.toLowerCase(), el.id && "#" + el.id, el.getAttribute("role") && "@" + el.getAttribute("role"), el.getAttribute("aria-label") && "[" + el.getAttribute("aria-label").slice(0, 32) + "]", (el.dataset && (el.dataset.name || el.dataset.testid)) && "{" + (el.dataset.name || el.dataset.testid) + "}", text(el) && '"' + text(el) + '"', src(el) && "<" + src(el) + ">"].filter(Boolean).join("");
  const keys = new Map(), seen = new Map();
  const keyOf = (el) => {
    if (keys.has(el)) return keys.get(el);
    const base = ownKey(el), n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const k = n > 1 ? `${base}~${n}` : base;
    keys.set(el, k);
    return k;
  };
  /** Stacking: a pinned or landmark element on screen that another layer paints over at every sample point
      (its centre and four inset points) is covered. Elements that take no pointer are not judged. */
  const covered = (el, r) => {
    if (getComputedStyle(el).pointerEvents === "none") return false;
    const x0 = Math.max(0, r.left), x1 = Math.min(vw, r.right), y0 = Math.max(0, r.top), y1 = Math.min(vh, r.bottom);
    if (x1 - x0 < 2 || y1 - y0 < 2) return false;
    const pts = [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]].map(([fx, fy]) => [x0 + (x1 - x0) * fx, y0 + (y1 - y0) * fy]);
    return pts.every(([x, y]) => { const hit = document.elementFromPoint(x, y); return hit && !el.contains(hit) && !hit.contains(el); });
  };
  const set = new Set(uniq);
  const rows = [];
  for (const el of uniq) {
    const r = el.getBoundingClientRect();
    const pin = pinned(el);
    const op = shownStyle(el);
    const inView = r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh;
    // A pinned element counts as shown only on screen; one in the flow counts wherever it sits in the page.
    const under = inView && (pin || el.matches(LANDMARK)) && op > 0.05 && covered(el, r);
    const shown = op > 0.05 && r.width >= 1 && r.height >= 1 && (!pin || inView) && !under;
    let parent = null;
    for (let e = el.parentElement; e; e = e.parentElement) if (set.has(e)) { parent = keyOf(e); break; }
    rows.push({
      key: keyOf(el), parent, landmark: el.matches(LANDMARK), canvas: el.tagName === "CANVAS",
      control: isControl(el), cursor: hoverCursor.get(el) ?? getComputedStyle(el).cursor, pinned: pin, shown, inView, covered: under,
      x: Math.round(r.left), y: Math.round(r.top + (pin ? 0 : scrollY)), w: Math.round(r.width), h: Math.round(r.height),
      vx: Math.round(r.left), vy: Math.round(r.top),
    });
  }
  const de = document.documentElement;
  return { scrollY: Math.round(scrollY), scrollHeight: de.scrollHeight, overflowX: de.scrollWidth - de.clientWidth, rows };
  };
  Object.defineProperty(window, "__liveWalk", { value: { snapshot, controls, hovered: (el) => hoverCursor.set(el, getComputedStyle(el).cursor) } });
}

/* ---- judging (pure) ---- */

/** Findings that need no base: a control without a pointer cursor, a page that scrolls sideways. */
export function invariantFindings(snap, ctx) {
  const out = [];
  if (!ctx.touch) {
    for (const r of snap.rows) {
      if (r.control && r.shown && !POINTERS.test(r.cursor)) out.push({ ...ctx, kind: "cursor", key: r.key, detail: `a control shows the "${r.cursor}" cursor, not a pointer` });
    }
  }
  if (snap.overflowX > 1) out.push({ ...ctx, kind: "overflow", key: "page", detail: `the page scrolls sideways by ${snap.overflowX}px` });
  return out;
}

/** Base against preview at one stop: vanished, appeared, moved. A child of an element already reported is
    folded into it, and elements that shifted together are one finding. */
/** Which way and roughly how far, in power-of-two bands (4-8, 8-16, 16-32 px ...): a re-walk that measures the same
    shift a pixel differently keeps the finding's id; a move the other way or of another size gets a new one. */
export const band = (d, pos, neg) => (Math.abs(d) <= MOVE_PX ? "" : `${d > 0 ? pos : neg}~${2 ** Math.floor(Math.log2(Math.abs(d)))}`);

export function diffFindings(base, prev, ctx) {
  const b = new Map(base.rows.map((r) => [r.key, r])), p = new Map(prev.rows.map((r) => [r.key, r]));
  const out = [];
  const gone = new Set(); // vanished or appeared: their children fold into them. A resized element folds nothing.
  const underReported = (r, map) => { for (let k = r.parent; k; k = map.get(k)?.parent) if (gone.has(k)) return true; return false; };
  for (const r of base.rows) {
    const q = p.get(r.key);
    if (r.shown && !q?.shown && !underReported(r, b)) { gone.add(r.key); out.push({ ...ctx, kind: "vanished", key: r.key, detail: !q ? "missing from the page" : q.covered ? "covered by another layer" : "on the page but not shown" }); }
  }
  for (const r of prev.rows) {
    const q = b.get(r.key);
    if (r.shown && !q?.shown && !underReported(r, p)) { gone.add(r.key); out.push({ ...ctx, kind: "appeared", key: r.key, detail: q ? "shown here, hidden on the base" : "not on the base" }); }
  }
  const shifts = new Map();
  for (const r of base.rows) {
    const q = p.get(r.key);
    if (!r.shown || !q?.shown || underReported(r, b)) continue;
    const dx = q.x - r.x, dy = q.y - r.y, dw = q.w - r.w, dh = q.h - r.h;
    if (Math.abs(dw) > MOVE_PX || Math.abs(dh) > MOVE_PX) { out.push({ ...ctx, kind: "resized", key: r.key, detail: `size ${r.w}×${r.h} → ${q.w}×${q.h}` }); continue; }
    if (Math.abs(dx) <= MOVE_PX && Math.abs(dy) <= MOVE_PX) continue;
    const sk = `${Math.round(dx / 2) * 2},${Math.round(dy / 2) * 2}`;
    if (!shifts.has(sk)) shifts.set(sk, { dx, dy, keys: [] });
    shifts.get(sk).keys.push(r.key);
  }
  for (const { dx, dy, keys } of shifts.values()) {
    const top = keys.filter((k) => !keys.includes(b.get(k)?.parent));
    out.push({ ...ctx, kind: "moved", key: `${top[0]} ${band(dx, "right", "left")} ${band(dy, "down", "up")}`.trim(), detail: `${keys.length === 1 ? top[0] : `${keys.length} elements, first ${top[0]},`} moved ${dx}px across and ${dy}px down` });
  }
  return out;
}

/** Per-cell mean channel delta of two equal-size RGBA images on a cols×rows grid → Set of "c,r" that differ. */
export function differingCells(a, b, rect = { x: 0, y: 0, w: a.width, h: a.height }, grid = GRID, threshold = CELL_DIFF) {
  const cells = new Set();
  if (a.width !== b.width || a.height !== b.height) return cells;
  const cw = rect.w / grid.cols, ch = rect.h / grid.rows;
  for (let cy = 0; cy < grid.rows; cy++) for (let cx = 0; cx < grid.cols; cx++) {
    let sum = 0, n = 0;
    const x0 = Math.floor(rect.x + cx * cw), x1 = Math.floor(rect.x + (cx + 1) * cw), y0 = Math.floor(rect.y + cy * ch), y1 = Math.floor(rect.y + (cy + 1) * ch);
    for (let y = Math.max(0, y0); y < Math.min(a.height, y1); y += 2) for (let x = Math.max(0, x0); x < Math.min(a.width, x1); x += 2) {
      const i = (y * a.width + x) * 4;
      sum += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
      n += 3;
    }
    if (n && sum / n > threshold) cells.add(`${cx},${cy}`);
  }
  return cells;
}

/** Drawn content: for each canvas shown on both sides at the same place, the cells that differ from the base,
    minus cells that change on their own between two frames on either side (idle motion). */
export function drawnFindings(base, prev, ctx) {
  const out = [];
  if (!base.frames || !prev.frames || base.scrollY !== prev.scrollY) return out;
  const pm = new Map(prev.rows.map((r) => [r.key, r]));
  for (const r of base.rows) {
    const q = pm.get(r.key);
    if (!r.canvas || !r.shown || !q?.shown || !r.inView) continue;
    const rect = { x: Math.max(0, r.vx), y: Math.max(0, r.vy), w: Math.min(r.w, base.frames[0].width - Math.max(0, r.vx)), h: Math.min(r.h, base.frames[0].height - Math.max(0, r.vy)) };
    if (rect.w < 8 || rect.h < 8) continue;
    const live = new Set([...differingCells(base.frames[0], base.frames[1], rect), ...differingCells(prev.frames[0], prev.frames[1], rect)]);
    const diff = [...differingCells(base.frames[1], prev.frames[1], rect)].filter((c) => !live.has(c)).sort();
    if (!diff.length) continue;
    out.push({ ...ctx, kind: "drawn", key: r.key, detail: `${diff.length} of ${GRID.cols * GRID.rows} cells of the canvas paint differently from the base (cells ${diff.join(" ")}) (${live.size} cells that move on their own were left out)` });
  }
  return out;
}

/** Ids marked intended are accounted for; everything else must be fixed before the link goes out. */
export function judge(findings, intended = []) {
  const want = new Set(intended);
  const all = findings.map((f) => ({ ...f, id: findingId(f) }));
  const unaccounted = all.filter((f) => !want.has(f.id));
  return { findings: all, unaccounted, unknownIntended: [...want].filter((id) => !all.some((f) => f.id === id)) };
}

/* ---- the record the send gate reads ---- */

/** Shared by every session of a cloud project (/mnt/project-files); a laptop keeps its own. */
export function recordDir(env = process.env, exists = existsSync) {
  if (env.LIVE_WALK_DIR) return env.LIVE_WALK_DIR;
  if (exists("/mnt/project-files/")) return "/mnt/project-files/live-walk";
  return join(homedir(), ".claude", "live-walk");
}
export const recordPath = (url, dir = recordDir()) => join(dir, `${new URL(url).hostname}.json`);

/** The gate's question for a served commit: was it walked, and is nothing left unaccounted? */
export function verifyRecord(record, served) {
  if (!served?.commit) return { ok: false, reason: "the preview has no build stamp, so its walk cannot be matched to what it serves" };
  if (!record) return { ok: false, reason: "this preview has not been walked" };
  if (!record.base || host(record.base) === host(record.url)) return { ok: false, reason: "the last walk compared the preview with itself, so it shows nothing: walk it against the link he last approved, or main's preview" };
  if (record.commit !== served.commit) return { ok: false, reason: `the last walk was of ${String(record.commit).slice(0, 7)}, but the preview now serves ${served.commit.slice(0, 7)}: walk it again` };
  if (record.unaccounted > 0) return { ok: false, reason: `the walk of ${served.commit.slice(0, 7)} left ${record.unaccounted} finding(s) neither fixed nor marked intended (${record.report})` };
  return { ok: true, reason: `walked at ${served.commit.slice(0, 7)}: ${record.findings} finding(s), all marked intended` };
}

const writeWhole = (path, text) => { const tmp = `${path}.${process.pid}.tmp`; writeFileSync(tmp, text); renameSync(tmp, path); };

async function servedBuild(url) {
  try {
    const res = await fetch(`${new URL(url).origin}/api/build`, { cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

/* ---- driving the browser ---- */

const settleInPage = () => new Promise((resolve) => {
  const t0 = performance.now();
  const tick = () => {
    const running = document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getTiming?.().iterations !== Infinity);
    if (!running.length || performance.now() - t0 > 4000) requestAnimationFrame(() => requestAnimationFrame(resolve));
    else setTimeout(tick, 100);
  };
  tick();
});

async function trackpad(page, dir, total, until = Infinity) {
  let sent = 0;
  for (const d of [1, 2, 4, 6, 9, 12, 15]) { await page.mouse.wheel(0, dir * d); sent += d; await page.waitForTimeout(8); }
  while (sent < total * 0.6 && Date.now() < until) { await page.mouse.wheel(0, dir * 24); sent += 24; await page.waitForTimeout(8); }
  let v = 24;
  while (v > 0.5 && Date.now() < until) { v *= 0.94; const d = Math.max(1, Math.round(v)); await page.mouse.wheel(0, dir * d); sent += d; await page.waitForTimeout(16); }
}
const position = (page) => page.evaluate(() => ({ y: scrollY, max: document.documentElement.scrollHeight - innerHeight }));
/** Real trackpad flicks toward a fraction of the page for up to GESTURE_MS, then the rest in one jump, so a long
    page costs seconds, not minutes; the gestures have already run every scroll handler on the way. */
async function scrollTo(page, frac) {
  const until = Date.now() + GESTURE_MS;
  let { y, max } = await position(page);
  while (max > 0 && y < max * frac - 2 && Date.now() < until) {
    await trackpad(page, 1, Math.min(2500, max * frac - y), until);
    ({ y, max } = await position(page));
  }
  if (max > 0 && y < max * frac - 2) await page.evaluate((t) => scrollTo(0, t), Math.round(max * frac));
}
/** Mouse notches back up (the way a header comes back), a jump for the rest of a long page, then notches at the top. */
async function notchesToTop(page) {
  const notch = async () => { await page.mouse.wheel(0, -100); await page.waitForTimeout(140); };
  const until = Date.now() + GESTURE_MS;
  while ((await position(page)).y > 0 && Date.now() < until) await notch();
  if ((await position(page)).y > 600) await page.evaluate(() => scrollTo(0, 600));
  for (let i = 0; i < 8 && (await position(page)).y > 0; i++) await notch();
  if ((await position(page)).y > 0) await page.evaluate(() => scrollTo(0, 0));
}

/** One side (base or preview) in one viewport and state: the stops, each with its snapshot and two frames. */
async function walkSide(browser, url, vp) {
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
  await context.addInitScript(installInPage);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 160)));
  log(`${url} ${vp.name}: loading`);
  const res = await page.goto(url, { waitUntil: "load", timeout: 45000 });
  if (!res || res.status() >= 400) { await context.close(); throw new Error(`${url} answered ${res ? res.status() : "nothing"}`); }
  await page.waitForTimeout(600);
  await page.mouse.move(vp.width / 2, vp.height / 2);
  const stops = [];
  const stop = async (name) => {
    log(`${name}: settling`);
    await page.evaluate(settleInPage);
    log(`${name}: snapshot`);
    const snap = await page.evaluate(() => window.__liveWalk.snapshot());
    log(`${name}: frames`);
    const f0 = decodePng(await page.screenshot());
    await page.waitForTimeout(400);
    const f1 = decodePng(await page.screenshot());
    stops.push({ name, ...snap, frames: [f0, f1] });
    log(`${url} ${vp.name}: ${name} (${snap.rows.length} elements, scroll ${snap.scrollY} of ${snap.scrollHeight})`);
  };
  await stop("load");
  if (!vp.hasTouch) {
    // Pointer over every control on screen, in reading order; each one's cursor is read while it is hovered.
    const list = await page.evaluateHandle(() => window.__liveWalk.controls());
    const handles = [...(await list.getProperties()).values()].map((h) => h.asElement()).filter(Boolean);
    for (const h of handles.slice(0, MAX_HOVERS)) {
      const box = await h.boundingBox().catch(() => null);
      if (!box || box.y + box.height < 0 || box.y > vp.height || box.width < 1) continue;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
      await page.waitForTimeout(60);
      await h.evaluate((el) => window.__liveWalk.hovered(el)).catch(() => {});
    }
    await page.mouse.move(vp.width / 2, vp.height / 2, { steps: 6 });
    await stop("after hovering every control");
  }
  await scrollTo(page, 0.5); await stop("scrolled to the middle");
  await scrollTo(page, 1); await stop("scrolled to the bottom");
  await notchesToTop(page); await stop("back at the top");
  await context.close();
  return { stops, errors };
}

/* ---- CLI ---- */

export function parseArgs(argv) {
  const o = { states: [], intended: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => argv[++i];
    if (a === "--url") o.url = v();
    else if (a === "--base") o.base = v();
    else if (a === "--state") o.states.push(v());
    else if (a === "--intended") o.intended.push(...v().split(",").map((s) => s.trim()).filter(Boolean));
    else if (a === "--out") o.out = v();
    else if (a === "--verify") o.verify = true;
    else if (a === "--viewport") o.only = v();
    else if (a === "--help") o.help = true;
  }
  return o;
}

export async function walk({ url, base, states = [], only, require: req = createRequire(join(process.cwd(), "x")) }) {
  const { chromium } = req("playwright");
  const browser = await chromium.launch(chromiumLaunchOptions());
  const findings = [];
  try {
    for (const vp of VIEWPORTS.filter((v) => !only || v.name === only)) {
      for (const state of stateCombos(states)) {
        const [b, p] = [await walkSide(browser, sideUrl(url, base, state), vp), await walkSide(browser, sideUrl(url, url, state), vp)];
        for (const e of p.errors.filter((e) => !b.errors.includes(e))) findings.push({ kind: "error", viewport: vp.name, state: stateLabel(state), stop: "any", key: e, detail: "uncaught page error" });
        p.stops.forEach((ps, i) => {
          const ctx = { viewport: vp.name, state: stateLabel(state), stop: ps.name, touch: !!vp.hasTouch };
          findings.push(...invariantFindings(ps, ctx), ...diffFindings(b.stops[i], ps, ctx), ...drawnFindings(b.stops[i], ps, ctx));
        });
      }
    }
  } finally { await browser.close(); }
  return foldStops(findings);
}

const line = (f) => `${f.id}  ${f.kind.padEnd(8)} ${f.viewport}, ${f.state}, ${f.stop}: ${f.key} — ${f.detail}`;

async function main(argv) {
  const o = parseArgs(argv);
  if (o.help || !o.url) {
    console.error("Usage: node live-walk.mjs --url <preview link> [--base <url>] [--state name=a,b]... [--intended id,id] [--out dir] [--viewport desktop|mobile]\n       node live-walk.mjs --verify --url <preview link>\nExit 0 nothing unaccounted · 1 findings to fix or mark intended · 3 could not load or read.");
    process.exit(o.help ? 0 : EXIT.UNREADABLE);
  }
  const served = await servedBuild(o.url);
  const path = recordPath(o.url);
  if (o.verify) {
    let record = null;
    try { record = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null; }
    catch (e) { console.error(`live-walk: ${new URL(o.url).origin}: the walk record ${path} is unreadable (${e.message}): walk again`); process.exit(EXIT.UNREADABLE); }
    const v = verifyRecord(record, served);
    (v.ok ? console.log : console.error)(`live-walk: ${new URL(o.url).origin}: ${v.reason}`);
    process.exit(v.ok ? EXIT.OK : record ? EXIT.FINDINGS : EXIT.UNREADABLE);
  }
  const base = o.base ?? defaultBase(o.url);
  if (base && host(base) === host(o.url)) { console.error("live-walk: the base is the preview itself, which shows nothing: name the link he last approved, or main's preview"); process.exit(EXIT.UNREADABLE); }
  if (!base) { console.error("live-walk: name the base with --base: the link he last approved for this work, else the main branch's preview"); process.exit(EXIT.UNREADABLE); }
  let raw;
  try { raw = await walk({ url: o.url, base, states: o.states, only: o.only }); }
  catch (e) { console.error(`live-walk: could not walk: ${e.message}`); process.exit(EXIT.UNREADABLE); }
  const res = judge(raw, o.intended);
  const out = o.out ?? join(recordDir(), "reports");
  mkdirSync(out, { recursive: true });
  const report = join(out, `${new URL(o.url).hostname}-${served?.commit?.slice(0, 7) ?? "unstamped"}.md`);
  writeFileSync(report, [`# Live walk: ${o.url}`, `Base: ${base} · states: ${stateCombos(o.states).map(stateLabel).join(" | ")} · served: ${served?.commit ?? "no stamp"}`, "", ...res.findings.map((f) => `- ${o.intended.includes(f.id) ? "intended " : ""}${line(f)}`), ""].join("\n"));
  mkdirSync(recordDir(), { recursive: true });
  if (!o.only) writeWhole(path, JSON.stringify({ url: o.url, base, states: o.states, commit: served?.commit ?? null, at: new Date().toISOString(), findings: res.findings.length, intended: o.intended, unaccounted: res.unaccounted.length, report }, null, 2));
  for (const id of res.unknownIntended) console.error(`live-walk: --intended ${id} matches no finding of this walk`);
  if (!res.unaccounted.length) { console.log(`live-walk: nothing unaccounted (${res.findings.length} finding(s) marked intended). Report: ${report}`); process.exit(EXIT.OK); }
  console.error(`live-walk: ${res.unaccounted.length} finding(s) to fix, or to pass to --intended when they are the change this link is for (and name them in its Check list):`);
  for (const f of res.unaccounted) console.error("  " + line(f));
  console.error(`Report: ${report}`);
  process.exit(EXIT.FINDINGS);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) main(process.argv.slice(2));
