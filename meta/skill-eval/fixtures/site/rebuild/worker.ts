export async function upload(file: Blob, url: string) {
  const res = await fetch(url, { method: "PUT", body: file, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`upload failed: ${res.status}`);
}
