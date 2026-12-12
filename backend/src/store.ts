import { list, put } from "@vercel/blob";
import type { RacesPayload } from "./model.js";

const KEY = "races.json";

type FetchFn = (url: string) => Promise<Response>;

/**
 * 404 → null (inget sparat än); andra fel kastas så att gammal data aldrig ersätts av misstag.
 * Läser via Blobs CDN utan cache-brytare: träffar i cachen räknas inte mot gratiskvoten
 * (10 000 läsningar/månad), och en överskrivning når CDN:en inom en minut.
 */
export async function readFromUrl(url: string, fetchFn: FetchFn = (u) => fetch(u, { cache: "no-store" })): Promise<RacesPayload | null> {
  const res = await fetchFn(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Blob-läsning misslyckades: HTTP ${res.status}`);
  return (await res.json()) as RacesPayload;
}

/**
 * Läser senaste payload. Med RACES_BLOB_URL satt används den direkt (ingen list()-operation,
 * som räknas mot Blob-kvoten); utan den hittas URL:en via list() en gång.
 */
export async function readPayload(): Promise<RacesPayload | null> {
  const direct = process.env.RACES_BLOB_URL;
  if (direct) return readFromUrl(direct);
  const { blobs } = await list({ prefix: KEY, limit: 1 });
  return blobs.length === 0 ? null : readFromUrl(blobs[0].url);
}

export async function writePayload(p: RacesPayload): Promise<string> {
  const blob = await put(KEY, JSON.stringify(p), {
    access: "public", addRandomSuffix: false, allowOverwrite: true,
    contentType: "application/json", cacheControlMaxAge: 3600,
  });
  return blob.url;
}
