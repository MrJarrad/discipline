import { inBand } from "../lib/hover-band";
export function Gallery({ items }: { items: { src: string; title: string }[] }) {
  return (
    <div className="grid gap-[var(--space-4)]">
      {items.map((it) => (
        <div key={it.src} className="tile" onPointerEnter={(e) => inBand(e.currentTarget.getBoundingClientRect()) && e.currentTarget.classList.add("is-hover")}>
          <img src={it.src} />
          <div className="caption">{it.title}</div>
        </div>
      ))}
    </div>
  );
}
