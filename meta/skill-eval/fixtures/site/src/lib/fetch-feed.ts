export const RETRIES = 3;
export async function fetchFeed(url: string) {
  for (let i = 0; i <= RETRIES; i++) {
    try { return await (await fetch(url)).json(); } catch (e) { if (i === RETRIES) throw e; }
  }
}
