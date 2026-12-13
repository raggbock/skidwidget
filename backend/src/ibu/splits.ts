// Mellantider och skytte under ett pågående skidskyttelopp ur IBU:s live-websocket (samma som
// biathlonworld.com/live använder): wss://api.biathlonworld.com/live/listen. Man skickar
// "S|<competitionCode>-<RSC>" och får först en hel ögonblicksbild "F|<ms>|{json}", sedan
// komprimerade ändringar ("D|…") som vi inte behöver: vi läser första bilden och stänger.
//   intermediates[]      – punkterna i ordning: START, INTERMEDIATE, RANGE_ENTER/RANGE_EXIT (skjutning n), FINISH
//   leaderBoard[position] – [{r: placering, b: nummerlapp, t: ledarens tid | d: "+avstånd", m: [bom per skjutning]}]
//   participants[]       – {b, n: EFTERNAMN, f: Förnamn, c: nation}
import { formatName } from "../fis/startlist.js";
import type { Mellantid, SplitRow } from "../fis/splits.js";

export const IBU_LIVE_WS = "wss://api.biathlonworld.com/live/listen";

interface Entry { r?: number; b: string; t?: string; d?: string; m?: number[] }
interface Point { type: string; position: string; meters?: number; shootingPosition?: string }
interface Snapshot {
  leaderBoard?: Record<string, Entry[]>;
  intermediates?: Point[];
  participants?: { b: string; n?: string; f?: string; c?: string }[];
  competitionStatus?: { resultStatus?: string };
}

const TOP = 3;

function label(p: Point): string | null {
  if (p.type === "INTERMEDIATE") return `${String((p.meters ?? 0) / 1000).replace(".", ",")} km`;
  if (p.type === "RANGE_EXIT") return `skjutning ${p.shootingPosition ?? "?"}`;
  if (p.type === "FINISH") return "mål";
  return null; // START och RANGE_ENTER visas inte
}

/** Bom per skjutning: [0, 1] → "0+1". */
const shooting = (m: number[] | undefined) => (m && m.length ? m.join("+") : undefined);

/** Läget vid senaste punkten täten passerat: topp 3 + svenskarna (med skytte). Null om inget passerats. */
export function parseIbuSplits(text: string): Mellantid | null {
  let data: Snapshot;
  try { data = JSON.parse(text); } catch { return null; }
  const board = data.leaderBoard ?? {};
  const points = (data.intermediates ?? [])
    .map((p) => ({ key: p.position, label: label(p), list: board[p.position] ?? [] }))
    .filter((p): p is { key: string; label: string; list: Entry[] } => p.label !== null);
  const passed = points.map((p) => p.list.filter((e) => e.r != null && (e.t || e.d)));
  let latest = -1;
  passed.forEach((l, i) => { if (l.length) latest = i; });
  if (latest < 0) return null;

  const people = new Map((data.participants ?? []).map((p) => [p.b, p]));
  const info = (bib: string) => {
    const p = people.get(bib);
    const nation = p?.c ?? "";
    return { namn: formatName(`${p?.n ?? ""} ${p?.f ?? ""}`.trim(), nation === "SWE") || `Nr ${bib}`, nation };
  };
  const row = (e: Entry, i: number): SplitRow => {
    const sk = shooting(e.m);
    return {
      plac: e.r ?? null, ...info(e.b),
      tid: e.t ?? (e.d === "0.0" ? "+0.0" : e.d ?? null),
      punkt: points[i].label,
      ...(sk ? { skytte: sk } : {}),
    };
  };

  const topp = passed[latest].slice(0, TOP).map((e) => row(e, latest));
  const svenskar = (data.participants ?? []).filter((p) => p.c === "SWE").map((p) => {
    let i = latest;
    while (i >= 0 && !passed[i].some((e) => e.b === p.b)) i--;
    return { i, r: i < 0 ? { plac: null, ...info(p.b), tid: null, punkt: null } : row(passed[i].find((e) => e.b === p.b)!, i) };
  }).sort((a, b) => b.i - a.i || (a.r.plac ?? Infinity) - (b.r.plac ?? Infinity)).map((x) => x.r as SplitRow);
  return { punkt: points[latest].label, topp, svenskar };
}

/** Är loppet fortfarande live enligt ögonblicksbilden? */
export function ibuSnapshotLive(text: string): boolean {
  try { return (JSON.parse(text) as Snapshot).competitionStatus?.resultStatus === "LIVE"; } catch { return false; }
}

/** Hämtar första ögonblicksbilden för ett lopp (competitionCode = eventId, RSC ur Competitions). */
export function ibuLiveSnapshot(competition: string, rsc: string, timeoutMs = 6000): Promise<string> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(IBU_LIVE_WS);
    const timer = setTimeout(() => { ws.close(); reject(new Error("IBU live: timeout")); }, timeoutMs);
    ws.onopen = () => ws.send(`S|${competition}-${rsc}`);
    ws.onmessage = (e) => {
      const s = String(e.data);
      if (!s.startsWith("F|")) return;
      clearTimeout(timer);
      ws.close();
      resolve(s.slice(s.indexOf("|", 2) + 1));
    };
    ws.onerror = () => { clearTimeout(timer); reject(new Error("IBU live: websocket-fel")); };
  });
}
