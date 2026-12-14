// inset-lib — how far content sits from the painted edge of the box that holds it, judged against the page's
// own spacing step (DISC-516).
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

export const INSET = { lineSteps: 2, touchSteps: 0.5, heightShare: 0.25, defaultUnit: 4, maxItems: 4000 };

/** Runs in the page (page.evaluate(readInsetsInPage, { within, unit })): raw gaps under the limits, and the step they
    were judged by. Self-contained: no closure over this module. */
export function readInsetsInPage(opts = {}) {
  const o = { lineSteps: 2, touchSteps: 0.5, heightShare: 0.25, defaultUnit: 4, maxItems: 4000, ...opts };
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
  const label = (el) => {
    const t = (el.getAttribute("aria-label") || el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 28);
    const role = el.getAttribute("role");
    const cls = [...el.classList].slice(0, 2).join(".");
    return [el.tagName.toLowerCase() + (el.id ? "#" + el.id : cls ? "." + cls : ""), role && `@${role}`, t && `"${t}"`].filter(Boolean).join(" ");
  };
  const items = [];
  // Text: each run of visible text, measured by its own line boxes.
  for (const root of roots) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && items.length < o.maxItems; n = walker.nextNode()) {
      if (!n.textContent.trim()) continue;
      const p = n.parentElement;
      if (!p || p.closest(MEDIA + ",script,style,noscript,template,option,select,textarea") || !shown(p)) continue;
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
      if (svg.parentElement?.closest("svg") || !shown(svg)) continue;
      const r = svg.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.width > 48 || r.height > 48) continue;
      items.push({ el: svg.parentElement, kind: "icon", r, what: svg.getAttribute("aria-label") ? `icon "${svg.getAttribute("aria-label")}"` : "an icon" });
    }
  }
  // Framed boxes inside framed boxes.
  for (const [el] of framed) { if (roots.includes(el)) continue; items.push({ el: el.parentElement, kind: "box", r: el.getBoundingClientRect(), what: label(el) }); }
  const lineMin = (h) => Math.max(unit, Math.min(o.lineSteps * unit, h * o.heightShare));
  const touchMin = o.touchSteps * unit;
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
      const min = it.kind !== "box" && across && !centred ? lineMin(b.height) : touchMin;
      if (centred && gaps[s] >= -0.25) continue;
      if (gaps[s] >= min - 1) continue; // a pixel of rounding either way is not a defect
      const opposite = { top: "bottom", bottom: "top", left: "right", right: "left" }[s];
      out.push({ el: box, box: label(box), side: s, opposite, item: it.what, kind: it.kind, gap: Math.round(gaps[s] * 10) / 10, min: Math.round(min * 10) / 10, boxRect: { x: Math.round(b.left), y: Math.round(b.top + scrollY), w: Math.round(b.width), h: Math.round(b.height) } });
    }
  }
  // What the box gives its content on the far side, the natural value to match (a select's text sits 12 px in).
  for (const g of out) { const v = least.get(g.el)[g.opposite]; g.opposite = framed.get(g.el).sides.has(g.opposite) && Number.isFinite(v) ? Math.round(v * 10) / 10 : null; delete g.el; }
  return { unit, unitFrom, gaps: out };
}

const steps = (v, unit) => { const n = Math.round((v / unit) * 10) / 10; return `${n} step${n === 1 ? "" : "s"}`; };
const OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" };

/** One finding per box and side, the closest item named; pure, shared by live-walk, inset-check and capture-states. */
export function insetFindings(raw, ctx = {}) {
  const worst = new Map();
  for (const g of raw.gaps) {
    const k = `${g.box}|${g.side}`;
    const prev = worst.get(k);
    if (!prev) worst.set(k, { ...g, count: 1 });
    else if (g.gap < prev.gap) worst.set(k, { ...g, count: prev.count + 1 });
    else prev.count++;
  }
  return [...worst.values()].map((g) => {
    // The far side's inset when it is a sane one (a select's text 12 px in); else two steps, the least for text.
    const across = g.side === "left" || g.side === "right";
    const matchOpposite = across && g.kind !== "box" && g.opposite !== null && g.opposite >= g.min && g.opposite <= 6 * raw.unit;
    const want = matchOpposite ? g.opposite : Math.ceil(Math.max(g.min, INSET.lineSteps * raw.unit) / raw.unit - 0.01) * raw.unit;
    const near = g.gap <= 0.5 ? "touches" : `sits ${g.gap}px from`;
    const more = g.count > 1 ? ` (and ${g.count - 1} more on that side)` : "";
    return {
      ...ctx, kind: "inset", key: `${g.box} ${g.side}`,
      detail: `${g.item} ${near} the ${g.side} edge of ${g.box}${more}; the least is ${g.min}px (${steps(g.min, raw.unit)} of ${raw.unit}px from ${raw.unitFrom}); give it ${want}px (${steps(want, raw.unit)})${matchOpposite ? `, as its ${OPPOSITE[g.side]} side has` : ""}`,
      measured: { gap: g.gap, min: g.min, unit: raw.unit, box: g.boxRect },
    };
  });
}
