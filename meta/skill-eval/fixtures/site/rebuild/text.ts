export function showWords(headline: HTMLElement) {
  for (const word of headline.querySelectorAll<HTMLElement>("[data-word]")) {
    word.style.opacity = "1";
  }
}
