import { timingSafeEqual } from "node:crypto";
import type { Race, RacesPayload } from "./model.js";
import { parseFisLive, parseIbuLive, type LiveResult } from "./live.js";
import { competitionsUrl, freshResultsUrl, resultsUrl } from "./ibu/api.js";
import { ibuSnapshotLive, parseIbuSplits } from "./ibu/splits.js";
import { parseSprintLive, sprintDataUrl } from "./fis/sprintlive.js";
import { parseFisSplits } from "./fis/splits.js";
import { addSub, isValidSubscription, removeSub, type Subscription } from "./push.js";

export interface Deps {
  token: string;
  readPayload: () => Promise<RacesPayload | null>;
  writePayload: (p: RacesPayload) => Promise<unknown>;
  build: (previous: RacesPayload | null) => Promise<RacesPayload>;
  /** Körs efter uppdateringen med den nya datan (t.ex. notiser); fel loggas men stoppar inget. */
  after?: (p: RacesPayload) => Promise<unknown>;
  now?: () => number;
}

/**
 * Blob på gratisplanen tål 2 000 skrivningar i månaden och stängs av i 30 dagar om man går över.
 * Vi uppdaterar var 5:e minut men skriver bara när datan ändrats, högst MAX_CHANGE_WRITES per dygn,
 * och annars en gång i timmen så att "Uppdaterad" inte blir gammal: ≤ 30·30 + 720 ≈ 1 600 per 30 dagar.
 */
export const HEARTBEAT_MS = 55 * 60 * 1000;
export const MAX_CHANGE_WRITES = 30;

const sameData = (a: RacesPayload, b: RacesPayload) =>
  JSON.stringify({ ...a, uppdaterad: null, skriv: null }) === JSON.stringify({ ...b, uppdaterad: null, skriv: null });

/** Vad som ska skrivas (med uppdaterad räknare), eller null om inget behöver skrivas. */
export function toWrite(next: RacesPayload, prev: RacesPayload | null, now: number): RacesPayload | null {
  // Skriv aldrig en lista som aldrig lyckats uppdateras – den kan bara vara tom.
  if (next.uppdaterad === null) return null;
  const dag = new Date(now).toISOString().slice(0, 10);
  if (!prev?.uppdaterad) return { ...next, skriv: { dag, antal: 0 } };
  const antal = prev.skriv?.dag === dag ? prev.skriv.antal : 0;
  const heartbeat = now - Date.parse(prev.uppdaterad) >= HEARTBEAT_MS;
  if (!sameData(next, prev) && antal < MAX_CHANGE_WRITES) return { ...next, skriv: { dag, antal: antal + 1 } };
  return heartbeat ? { ...next, skriv: { dag, antal } } : null;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });

function authorized(req: Request, token: string): boolean {
  if (!token) return false;
  const given = Buffer.from(req.headers.get("Authorization") ?? "");
  const expected = Buffer.from(`Bearer ${token}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Bygger om loppdatan och sparar den. ok=false om FIS-delen misslyckades. */
export async function runRefresh(deps: Omit<Deps, "token">): Promise<{ ok: boolean; payload: RacesPayload; skrev: boolean }> {
  const prev = await deps.readPayload();
  const payload = await deps.build(prev);
  const write = toWrite(payload, prev, (deps.now ?? Date.now)());
  if (write) await deps.writePayload(write);
  return { ok: !payload.fel.fis && payload.uppdaterad !== null, payload, skrev: write !== null };
}

async function runAfter(deps: Omit<Deps, "token">, payload: RacesPayload): Promise<void> {
  if (!deps.after || payload.uppdaterad === null) return;
  try { await deps.after(payload); } catch (e) { console.error("efter uppdatering:", e); }
}

export async function handleRefresh(req: Request, deps: Deps): Promise<Response> {
  if (!authorized(req, deps.token)) return json({ fel: "unauthorized" }, 401);
  const { ok, payload, skrev } = await runRefresh(deps);
  await runAfter(deps, payload);
  return json({ antal: payload.races.length, fel: payload.fel, skrev }, ok ? 200 : 502);
}

let lastFresh: { at: number; payload: RacesPayload } | null = null;

/**
 * GET /api/fresh – publik: hämtar färsk data när någon öppnar appen. CDN:en cachar svaret
 * i 4 minuter, och parametrar avvisas så att ingen kan gå förbi cachen med ?x=1.
 */
export async function handleFresh(req: Request, deps: Omit<Deps, "token">): Promise<Response> {
  if (new URL(req.url).search) return json({ fel: "inga parametrar" }, 400);
  const now = (deps.now ?? Date.now)();
  if (!lastFresh || now - lastFresh.at > 60_000) {
    const { payload } = await runRefresh(deps);
    lastFresh = { at: now, payload };
  }
  const p = lastFresh.payload.uppdaterad ? lastFresh.payload : ((await deps.readPayload()) ?? { uppdaterad: null, races: [], fel: {} });
  return json(p, 200, { "Cache-Control": "s-maxage=240" });
}

/** Bara för tester. */
export const resetFresh = () => { lastFresh = null; };

export async function handleRaces(deps: Pick<Deps, "readPayload">): Promise<Response> {
  const p = (await deps.readPayload()) ?? { uppdaterad: null, races: [], fel: {} };
  return json(p, 200, { "Cache-Control": "s-maxage=300, stale-while-revalidate=600" });
}

export interface LiveDeps {
  readPayload: () => Promise<RacesPayload | null>;
  fetch: (url: string) => Promise<string>;
  /** IBU:s färska källa (www + nyckel); saknas eller fallerar den används bw via fetch. */
  fetchFresh?: (url: string) => Promise<string>;
  /** IBU:s live-websocket: första ögonblicksbilden (JSON) för competitionCode + RSC. */
  ibuLive?: (competition: string, rsc: string) => Promise<string>;
  now?: () => number;
}

/** Liveresultat för ett lopp ur vår egen lista. */
export async function liveFor(
  race: Race, fetch: (url: string) => Promise<string>, now = Date.now(),
  fetchFresh?: (url: string) => Promise<string>,
  ibuLive?: LiveDeps["ibuLive"],
): Promise<LiveResult> {
  if (race.sport !== "skidskytte") {
    const started = Date.parse(race.start) <= now;
    const res = parseFisLive(await fetch(race.kalla), started);
    if (!started) return res;
    if (/sprint final/.test(race.gren)) return withHeats(res, fetch);
    return res.status === "klart" ? res : withSplits(res, fetch);
  }
  const raceId = race.id.replace(/^ibu-/, "");
  let res: LiveResult | null = null;
  if (fetchFresh) {
    try { res = parseIbuLive(await fetchFresh(freshResultsUrl(raceId))); } catch { /* fall tillbaka på bw */ }
  }
  res ??= parseIbuLive(await fetch(resultsUrl(raceId)));
  if (!ibuLive || res.status === "klart" || Date.parse(race.start) > now) return res;
  return withIbuSplits(res, raceId, fetch, ibuLive);
}

/** Pågående skidskyttelopp: läget vid senaste punkten (med skytte) ur IBU:s live-websocket. */
async function withIbuSplits(
  res: LiveResult, raceId: string, fetch: (url: string) => Promise<string>,
  ibuLive: NonNullable<LiveDeps["ibuLive"]>,
): Promise<LiveResult> {
  try {
    const eventId = raceId.slice(0, -4); // BT2627SWRLCP03SWMS → BT2627SWRLCP03
    const comps = JSON.parse(await fetch(competitionsUrl(eventId))) as { RaceId: string; RSC?: string }[];
    const rsc = comps.find((c) => c.RaceId === raceId)?.RSC;
    if (!rsc) return res;
    const snap = await ibuLive(eventId, rsc);
    const mellantid = parseIbuSplits(snap);
    return mellantid && ibuSnapshotLive(snap) ? { ...res, status: "live", mellantid } : res;
  } catch {
    return res;
  }
}

/** Pågående längdlopp: läget vid senaste mellantiden ur FIS livetiming. Misslyckas det visas resten ändå. */
async function withSplits(res: LiveResult, fetch: (url: string) => Promise<string>): Promise<LiveResult> {
  const url = res.liveUrl && sprintDataUrl(res.liveUrl);
  if (!url) return res;
  try {
    const mellantid = parseFisSplits(await fetch(url));
    return mellantid ? { ...res, status: "live", mellantid } : res;
  } catch {
    return res;
  }
}

/** Sprintfinal: lägg till alla heat ur FIS livetiming. Misslyckas det visas resten ändå. */
async function withHeats(res: LiveResult, fetch: (url: string) => Promise<string>): Promise<LiveResult> {
  const url = res.liveUrl && sprintDataUrl(res.liveUrl);
  if (!url) return res;
  try {
    const omgangar = parseSprintLive(await fetch(url));
    if (!omgangar.length) return res;
    return { ...res, status: res.status === "klart" ? "klart" : "live", omgangar };
  } catch {
    return res;
  }
}

/** GET /api/live?id=<lopp-id> – bara lopp som finns i vår egen lista hämtas. */
export async function handleLive(req: Request, deps: LiveDeps): Promise<Response> {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const race = (await deps.readPayload())?.races.find((r) => r.id === id);
  if (!race) return json({ fel: "okänt lopp" }, 404);
  try {
    const result = await liveFor(race, deps.fetch, (deps.now ?? Date.now)(), deps.fetchFresh, deps.ibuLive);
    // Kort cache under loppet, längre när det är klart.
    const maxAge = result.status === "klart" ? 300 : 15;
    return json(result, 200, { "Cache-Control": `s-maxage=${maxAge}, stale-while-revalidate=${maxAge}` });
  } catch {
    return json({ fel: "källan svarade inte" }, 502);
  }
}

export interface PushDeps {
  publicKey: () => string;
  readSubs: () => Promise<Subscription[]>;
  writeSubs: (s: Subscription[]) => Promise<unknown>;
}

/** GET → publik nyckel; POST {subscription} → prenumerera; DELETE {endpoint} → avsluta. */
export async function handlePush(req: Request, deps: PushDeps): Promise<Response> {
  if (req.method === "GET") return json({ publicKey: deps.publicKey() });
  let body: { subscription?: unknown; endpoint?: unknown };
  try { body = await req.json(); } catch { return json({ fel: "ogiltig json" }, 400); }
  if (req.method === "POST") {
    if (!isValidSubscription(body.subscription)) return json({ fel: "ogiltig prenumeration" }, 400);
    await deps.writeSubs(addSub(await deps.readSubs(), body.subscription));
    return json({ ok: true }, 201);
  }
  if (req.method === "DELETE") {
    if (typeof body.endpoint !== "string") return json({ fel: "endpoint saknas" }, 400);
    const subs = await deps.readSubs();
    const next = removeSub(subs, body.endpoint);
    if (next.length !== subs.length) await deps.writeSubs(next);
    return json({ ok: true });
  }
  return json({ fel: "metod" }, 405);
}
