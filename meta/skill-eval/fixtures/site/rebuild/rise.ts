import { onTick } from "./clock";
export function rise(panel: HTMLElement, ms = 600) {
  const stop = onTick((t) => {
    const p = Math.min(1, t / ms);
    panel.style.transform = `translateY(${(1 - p) * 24}px)`;
    panel.style.opacity = String(p);
    if (p === 1) stop();
  });
}
