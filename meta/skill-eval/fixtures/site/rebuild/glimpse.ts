export function hoverTile(tile: HTMLElement, caption: HTMLElement) {
  tile.addEventListener("pointerenter", () => {
    tile.style.transform = "translateY(-6px)";
    setTimeout(() => (caption.style.opacity = "1"), 120);
  });
  tile.addEventListener("pointerleave", () => {
    tile.style.transform = "";
    caption.style.opacity = "0";
  });
}
