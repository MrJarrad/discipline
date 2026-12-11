export type Tick = (t: number) => void;
const subs = new Set<Tick>();
let start = 0;
function frame(now: number) {
  if (!start) start = now;
  for (const s of subs) s(now - start);
  if (subs.size) requestAnimationFrame(frame);
}
export function onTick(fn: Tick) {
  subs.add(fn);
  if (subs.size === 1) requestAnimationFrame(frame);
  return () => subs.delete(fn);
}
