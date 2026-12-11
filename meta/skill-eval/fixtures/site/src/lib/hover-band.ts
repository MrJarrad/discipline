/* Only tiles whose centre sits inside the central band of the viewport take a hover state. */
export const BAND = 0.4; // share of the viewport height
export function inBand(rect: DOMRect, vh = window.innerHeight) {
  const mid = rect.top + rect.height / 2;
  return Math.abs(mid - vh / 2) <= (vh * BAND) / 2;
}
