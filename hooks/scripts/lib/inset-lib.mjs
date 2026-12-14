// inset-lib — how far content sits from the painted edge of the box that holds it, judged against the page's
// own spacing step (DISC-517).
// Why. On 14 Dec 2026 Jarrad found Tally's select chevrons jammed against the trigger's border and the journey
// canvas's buttons and count touching its border. Nothing measured that: design-craft says "nothing crammed" in
// prose, audit-build compares a build with its Figma frame (Tally is built from React Bits Pro, with no frame),
// and the live walk compares a preview with a base, so a defect present on both, or on a page it never walks,
// passes. This measures the inset itself, so it holds with no design file and no base.
//
// A framed box is one that paints its edge: a visible border on a side (that side only), or a fill or shadow that
// differs from what is behind it (all four sides). What it holds is judged against the box it sits in, the nearest
// framed ancestor:
//   text and icons   left and right: at least two spacing steps, or a quarter of the box's height if smaller
//                    (a 20 px badge), never under one step; top and bottom: not touching (half a step)
//   a framed box     not touching any side (half a step): the canvas's buttons
// Not judged: a box half its parent's width or height or more (layout: a header strip, a table row, a sidebar,
// joined buttons), inline highlights and gradient text, a glyph centred on that axis (an icon button, a one-digit
// badge), media (images, video, canvas, iframes: a bleed is deliberate), anything not wholly inside the box (a crop
// or a scroller's rows), the scrolling axis of a scroller, hidden and screen-reader-only content.
// Checked against ui.shadcn.com (dashboard, tasks, mail, blocks, select) and pro.reactbits.dev on 14 Dec 2026:
// no findings; the fixture's flush chevron, touching canvas buttons and flush listbox options: all found.
// The spacing step is the page's own: Tailwind's --spacing, else a --space-1/--spacing-1 token, else 4 px.

export const INSET = { lineSteps: 2, touchSteps: 0.5, boxSteps: 1, heightShare: 0.25, defaultUnit: 4, maxItems: 4000 };

/** Runs in the page (page.evaluate(readInsetsInPage, { within, unit })): raw gaps under the limits, and the step they
    were judged by. Self-contained: no closure over this module. */
export function readInsetsInPage(opts = {}) {
  const o = { lineSteps: 2, touchSteps: 0.5, boxSteps: 1, heightShare: 0.25, defaultUnit: 4, maxItems: 4000, ...opts };
  // Where to look: the whole page, or only what matches `within` (an open overlay's own elements).
  const roots = o.within ? [...document.querySelectorAll(o.within)] : [document.body];
  const px = (v) => {
    v = String(v || "").trim();
    if (!v) return NaN;
    const n = parseFloat(v);
    if (v.endsWith("rem")) return n * parseFloat(getComputedStyle(document.documentElement).fontSize);
    if (v.endsWith("em")) return n * parseFloat(getComputedStyle(document.body).fontSize);
    return n;
  };
  const rootCs = getComputedStyle(document.documentElement);
  let unit = o.unit, unitFrom = "--unit";
  for (const name of ["--spacing", "--space-1", "--spacing-1"]) {
    if (unit) break;
    const v = px(rootCs.getPropertyValue(name));
    if (v > 0 && v <= 16) { unit = v; unitFrom = name; }
  }
  if (!unit) { unit = o.defaultUnit; unitFrom = "default"; }
  const rgba = (c) => { const m = String(c).match(/[\d.]+/g); if (!m) return [0, 0, 0, 0]; return [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]]; };
  const behind = (el) => { for (let e = el.parentElement; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0.1) return c; } return [255, 255, 255, 1]; };
  const MEDIA = "img,video,canvas,iframe,picture,object,embed";
  const sides = ["top", "right", "bottom", "left"];
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const framedSides = (el, cs) => {
    if (el === document.body || el === document.documentElement) return null;
    if (el.matches(MEDIA) || el.closest("svg")) return null;
    if (cs.display === "inline" || cs.backgroundClip === "text" || cs.webkitBackgroundClip === "text") return null; // a highlight or gradient text, not a box
    const r = el.getBoundingClientRect();
    if (r.width < 12 || r.height < 12) return null;
    if (r.width >= innerWidth * 0.98 && r.height >= innerHeight * 0.98) return null; // the page itself
    const out = new Set();
    for (const s of sides) {
      const w = parseFloat(cs[`border${cap(s)}Width`]), st = cs[`border${cap(s)}Style`];
      if (w >= 1 && st !== "none" && st !== "hidden" && rgba(cs[`border${cap(s)}Color`])[3] > 0.1) out.add(s);
    }
    const bg = rgba(cs.backgroundColor), back = behind(el);
    const fill = (bg[3] > 0.1 && Math.max(...[0, 1, 2].map((i) => Math.abs(bg[i] * bg[3] + back[i] * (1 - bg[3]) - back[i]))) > 6) || cs.backgroundImage !== "none" || cs.boxShadow !== "none";
    if (fill) sides.forEach((s) => out.add(s));
    return out.size ? out : null;
  };
  const shown = (el) => (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true);
  const framed = new Map();
  const all = [...new Set(roots.flatMap((r) => [r, ...r.querySelectorAll("*")]))].slice(0, o.maxItems);
  for (const el of all) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || !shown(el)) continue;
    const s = framedSides(el, cs);
    if (s) framed.set(el, { sides: s, cs });
  }
  const holder = (el) => { for (let e = el; e; e = e.parentElement) if (framed.has(e)) return e; return null; };
  // A box's key is its tag, id or classes, role and aria-label: never its text, which changes run to run (a count,
  // a date) and would make the same defect a new finding each walk. Its label, for the sentence, adds the text.
  const keyOf = (el) => {
    const role = el.getAttribute("role"), aria = el.getAttribute("aria-label");
    const cls = [...el.classList].filter((c) => !/\d{2,}/.test(c)).slice(0, 3).join(".");
    return [el.tagName.toLowerCase() + (el.id ? "#" + el.id : cls ? "." + cls : ""), role && `@${role}`, aria && `[${aria.slice(0, 28)}]`].filter(Boolean).join(" ");
  };
  const label = (el) => {
    const t = el.getAttribute("aria-label") ? "" : (el.tagName === "SELECT" ? el.selectedOptions[0]?.text ?? "" : el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 28);
    return [keyOf(el), t && `"${t}"`].filter(Boolean).join(" ");
  };
  // Clipped away: screen-reader-only text, a box of 1 px or less that cuts off what is in it (overflow hidden or
  // clip, Tailwind v3 clip, v4 clip-path: inset(50%)). A display:contents wrapper, a zero-size anchor that lets its
  // content show, or a clip-path on a full-size box (a reveal) hides nothing, so its content is still judged.
  const clipped = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === "contents") continue;
      const r = e.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) continue;
      if (/hidden|clip/.test(cs.overflow) || (cs.clipPath && cs.clipPath !== "none") || (cs.clip && cs.clip !== "auto" && /absolute|fixed/.test(cs.position))) return true;
    }
    return false;
  };
  const items = [];
  // Text: each run of visible text, measured by its own line boxes.
  for (const root of roots) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && items.length < o.maxItems; n = walker.nextNode()) {
      if (!n.textContent.trim()) continue;
      const p = n.parentElement;
      if (!p || p.closest(MEDIA + ",script,style,noscript,template,option,select,textarea") || !shown(p) || clipped(p)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const rs = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
      if (!rs.length) continue;
      const r = { left: Math.min(...rs.map((x) => x.left)), right: Math.max(...rs.map((x) => x.right)), top: Math.min(...rs.map((x) => x.top)), bottom: Math.max(...rs.map((x) => x.bottom)) };
      if (r.right - r.left < 2 || r.bottom - r.top < 2) continue;
      items.push({ el: p, kind: "text", r, what: `"${n.textContent.replace(/\s+/g, " ").trim().slice(0, 24)}"` });
    }
    // Icons: an outermost svg up to 48 px (bigger is an illustration, judged as media).
    for (const svg of root.querySelectorAll("svg")) {
      if (svg.parentElement?.closest("svg") || !shown(svg) || clipped(svg)) continue;
      const r = svg.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.width > 48 || r.height > 48) continue;
      items.push({ el: svg.parentElement, kind: "icon", r, what: svg.getAttribute("aria-label") ? `icon "${svg.getAttribute("aria-label")}"` : "an icon" });
    }
  }
  // Framed boxes inside framed boxes.
  // Selects are read in pixels below; table parts are the table's layout, not boxes inset in it.
  for (const [el] of framed) {
    if (roots.includes(el) || /^(SELECT|TD|TH|TR|THEAD|TBODY|TFOOT|COL|COLGROUP|CAPTION)$/.test(el.tagName) || clipped(el)) continue;
    items.push({ el: el.parentElement, kind: "box", r: el.getBoundingClientRect(), what: label(el) });
  }
  const lineMin = (h) => Math.max(unit, Math.min(o.lineSteps * unit, h * o.heightShare));
  const touchMin = o.touchSteps * unit, boxMin = o.boxSteps * unit;
  const out = [], least = new Map(); // per box, the least inset of anything in it on each side
  for (const it of items) {
    const box = it.el && holder(it.el);
    if (!box) continue;
    const { sides: on, cs } = framed.get(box);
    const b = box.getBoundingClientRect();
    const inner = { left: b.left + parseFloat(cs.borderLeftWidth), right: b.right - parseFloat(cs.borderRightWidth), top: b.top + parseFloat(cs.borderTopWidth), bottom: b.bottom - parseFloat(cs.borderBottomWidth) };
    const r = it.r, eps = 0.5;
    if (r.left < inner.left - eps || r.right > inner.right + eps || r.top < inner.top - eps || r.bottom > inner.bottom + eps) continue; // cropped or scrolled out: not judged
    // A region: a box half its parent's width or height or more is layout (a header strip, a table row, a sidebar,
    // joined buttons), placed by the parent's grid, not inset in it. Only pieces (the canvas's buttons) are judged.
    const iw = inner.right - inner.left, ih = inner.bottom - inner.top;
    if (it.kind === "box" && (r.right - r.left >= iw * 0.5 || r.bottom - r.top >= ih * 0.5)) continue;
    const scrollsY = /auto|scroll/.test(cs.overflowY) && box.scrollHeight > box.clientHeight + 1;
    const scrollsX = /auto|scroll/.test(cs.overflowX) && box.scrollWidth > box.clientWidth + 1;
    const gaps = { top: r.top - inner.top, right: inner.right - r.right, bottom: inner.bottom - r.bottom, left: r.left - inner.left };
    const l = least.get(box) ?? least.set(box, { top: Infinity, right: Infinity, bottom: Infinity, left: Infinity }).get(box);
    for (const s of sides) l[s] = Math.min(l[s], gaps[s]);
    for (const s of sides) {
      if (!on.has(s)) continue;
      if (scrollsY && (s === "top" || s === "bottom")) continue;
      if (scrollsX && (s === "left" || s === "right")) continue;
      const across = s === "left" || s === "right";
      // A glyph centred on this axis (an icon button, a one-digit badge) is set by the box's size, not padding.
      const centred = it.kind !== "box" && Math.abs(gaps[s] - gaps[{ top: "bottom", bottom: "top", left: "right", right: "left" }[s]]) <= 1.5;
      const min = it.kind === "box" ? boxMin : across && !centred ? lineMin(b.height) : touchMin;
      if (centred && gaps[s] >= -0.25) continue;
      if (gaps[s] >= min - (it.kind === "box" ? 0.25 : 1)) continue; // text and icons: a pixel of rounding is not a defect
      const opposite = { top: "bottom", bottom: "top", left: "right", right: "left" }[s];
      out.push({ el: box, box: label(box), key: keyOf(box), side: s, opposite, item: it.what, kind: it.kind, gap: Math.round(gaps[s] * 10) / 10, min: Math.round(min * 10) / 10, boxRect: { x: Math.round(b.left), y: Math.round(b.top + scrollY), w: Math.round(b.width), h: Math.round(b.height) } });
    }
  }
  // Native selects: the browser draws the arrow (and a background-image chevron is no element), so the page cannot
  // measure them; their inner boxes go back for measureNativeArrows to read in pixels.
  const selects = [];
  for (const root of roots) for (const el of root.querySelectorAll("select:not([multiple])")) {
    if (!shown(el) || clipped(el)) continue;
    const cs = getComputedStyle(el), b = el.getBoundingClientRect();
    if (b.width < 12 || b.height < 12) continue;
    selects.push({ box: label(el), key: keyOf(el), h: b.height, drawn: cs.appearance === "none" ? (cs.backgroundImage !== "none" ? "background" : "none") : "native", radius: Math.max(0, Math.min(parseFloat(cs.borderTopLeftRadius) || 0, b.height / 2) - parseFloat(cs.borderLeftWidth)), inner: { x: b.left + parseFloat(cs.borderLeftWidth) + scrollX, y: b.top + parseFloat(cs.borderTopWidth) + scrollY, w: b.width - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth), h: b.height - parseFloat(cs.borderTopWidth) - parseFloat(cs.borderBottomWidth) }, boxRect: { x: Math.round(b.left), y: Math.round(b.top + scrollY), w: Math.round(b.width), h: Math.round(b.height) } });
  }
  // What the box gives its content on the far side, the natural value to match (a select's text sits 12 px in).
  for (const g of out) { const v = least.get(g.el)[g.opposite]; g.opposite = framed.get(g.el).sides.has(g.opposite) && Number.isFinite(v) ? Math.round(v * 10) / 10 : null; delete g.el; }
  return { unit, unitFrom, lineSteps: o.lineSteps, heightShare: o.heightShare, gaps: out, selects };
}

const steps = (v, unit) => { const n = Math.round((v / unit) * 10) / 10; return `${n} step${n === 1 ? "" : "s"}`; };
const OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" };

/** One finding per box and side, the closest item named; pure, shared by live-walk, inset-check and capture-states. */
export function insetFindings(raw, ctx = {}) {
  const worst = new Map();
  for (const g of raw.gaps) {
    const k = `${g.key ?? g.box}|${g.side}`;
    const prev = worst.get(k);
    if (!prev) worst.set(k, { ...g, count: 1 });
    else if (g.gap < prev.gap) worst.set(k, { ...g, count: prev.count + 1 });
    else prev.count++;
  }
  return [...worst.values()].map((g) => {
    // The far side's inset when it is a sane one (a select's text 12 px in); else two steps, the least for text.
    const across = g.side === "left" || g.side === "right";
    const matchOpposite = across && g.kind !== "box" && g.opposite !== null && g.opposite >= g.min && g.opposite <= 6 * raw.unit;
    // On the page's grid: the far side's inset to the nearest step, else two steps (or the least, if more).
    const want = matchOpposite ? Math.max(1, Math.round(g.opposite / raw.unit)) * raw.unit : Math.ceil(Math.max(g.min, INSET.lineSteps * raw.unit) / raw.unit - 0.01) * raw.unit;
    const near = g.gap <= 0.5 ? "touches" : `sits ${g.gap}px from`;
    const more = g.count > 1 ? ` (and ${g.count - 1} more on that side)` : "";
    return {
      ...ctx, kind: "inset", key: `${g.key ?? g.box} ${g.side}`,
      detail: `${g.item} ${near} the ${g.side} edge of ${g.box}${more}; the least is ${g.min}px (${steps(g.min, raw.unit)} of ${raw.unit}px from ${raw.unitFrom}); ${g.fix ? `${g.fix}, ${want}px (${steps(want, raw.unit)}) in` : `give it ${want}px (${steps(want, raw.unit)})`}${matchOpposite ? `, to match its ${OPPOSITE[g.side]} side (${g.opposite}px)` : ""}`,
      measured: { gap: g.gap, min: g.min, unit: raw.unit, box: g.boxRect },
    };
  });
}

/** Reads each native select's painted content in pixels: the right-most and left-most ink inside its border (the
    browser's arrow, an appearance:none background chevron, the chosen text), and adds a gap where either sits closer
    to the edge than text and icons may. `page` is a Playwright page; `raw` is readInsetsInPage's result. */
export async function measureNativeArrows(page, raw) {
  const { decodePng } = await import("./png-lib.mjs");
  const lineMin = (h) => Math.max(raw.unit, Math.min(raw.lineSteps * raw.unit, h * raw.heightShare));
  for (const sel of raw.selects ?? []) {
    // Whole pixels inside the border only: a border on a half pixel would paint its colour into a rounded crop.
    const x0 = Math.ceil(sel.inner.x), x1 = Math.floor(sel.inner.x + sel.inner.w), y0 = Math.ceil(sel.inner.y), y1 = Math.floor(sel.inner.y + sel.inner.h);
    if (x1 - x0 < 4 || y1 - y0 < 4) continue;
    const clip = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    let img;
    try { img = decodePng(await page.screenshot({ clip, fullPage: true })); } catch { continue; }
    const ink = inkColumns(img, 64, sel.radius ?? 0);
    if (!ink) continue;
    const min = lineMin(sel.h);
    const cut = (v) => Math.round(v * 10) / 10;
    const gaps = { left: cut(x0 - sel.inner.x + ink.first), right: cut(sel.inner.x + sel.inner.w - x1 + img.width - 1 - ink.last) };
    for (const side of ["right", "left"]) {
      if (gaps[side] >= min - 1) continue;
      // Padding cannot move what the browser draws: its own arrow stays about 3 px in, a background chevron sits
      // where background-position puts it. The advice names what does move it.
      const fix = side === "left" ? null : sel.drawn === "native"
        ? "padding cannot move the browser's own arrow (it stays about 3px in): set appearance: none and draw the chevron as an icon"
        : sel.drawn === "background" ? "padding cannot move a background chevron: set its background-position" : null;
      raw.gaps.push({ box: sel.box, key: sel.key, side, item: side === "right" ? "the select's arrow" : "the select's text", kind: "icon", gap: gaps[side], min: Math.round(min * 10) / 10, opposite: gaps[side === "right" ? "left" : "right"], boxRect: sel.boxRect, fix });
    }
  }
  return raw;
}

/** First and last columns holding ink in the middle half of the rows: a pixel far from the crop's commonest colour
    (its fill). Each row skips the columns a rounded corner of `radius` (plus a pixel of antialiasing) reaches, so a
    coloured border never reads as content. Pure, for tests. */
export function inkColumns(img, threshold = 64, radius = 0) {
  const counts = new Map();
  for (let i = 0; i < img.data.length; i += 4) { const k = (img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]; counts.set(k, (counts.get(k) ?? 0) + 1); }
  const fill = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const fr = fill >> 16, fg = (fill >> 8) & 255, fb = fill & 255;
  const corner = (y) => {
    const d = Math.max(0, radius - Math.min(y + 0.5, img.height - y - 0.5));
    return radius > 0 && d > 0 ? Math.ceil(radius - Math.sqrt(radius * radius - d * d)) + 1 : 0;
  };
  let first = -1, last = -1;
  for (let y = Math.floor(img.height / 4); y < Math.ceil((img.height * 3) / 4); y++) {
    const skip = corner(y);
    for (let x = skip; x < img.width - skip; x++) {
      const i = (y * img.width + x) * 4;
      if (Math.max(Math.abs(img.data[i] - fr), Math.abs(img.data[i + 1] - fg), Math.abs(img.data[i + 2] - fb)) > threshold) {
        if (first < 0 || x < first) first = x;
        if (x > last) last = x;
      }
    }
  }
  return first < 0 ? null : { first, last };
}
