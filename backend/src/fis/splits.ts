// Mellantider under ett pågående längdlopp ur FIS livetiming (live.fis-ski.com/cc-XXXX/main.xml).
//   racedef[i]     – [typ, nr, km]; typ "inter" eller "finish" ("bonuspoint" = bonuspoäng, hoppas över)
//   result[bib][i] – åkarens tid i ms vid punkt i (tid sedan start, även i intervallstart)
//   racers[bib]    – [fiskod, nummerlapp, EFTERNAMN, Förnamn, nation, färg, –, status, …]
//   startlist[i]   – [nummerlapp, –, –, –, starttid "11:16:00", …]; i heat-masstart (Davos) har varje
//                    heat en egen starttid, och tiderna räknas från heatets start. Mellantiderna rankas inom
//                    heatet, men i mål räknas alla heat ihop (det är tävlingens resultat).
import { formatName } from "./startlist.js";
import { fmtTime, unserializePhp } from "./sprintlive.js";

export interface SplitRow {
  plac: number | null;
  namn: string;
  nation: string;
  /** Ledarens tid ("11:23.4"), övrigas avstånd ("+12.3"), DNF/DNS, eller null (inte passerat än). */
  tid: string | null;
  /** Punkten raden gäller ("4,1 km", "mål"); svenskar längre bak kan ligga på en tidigare punkt. */
  punkt: string | null;
  /** Kvalheat (1, 2, …) i heat-masstart; saknas i vanliga lopp. */
  heat?: number;
  /** Skidskytte: bom per skjutning hittills, "0+1". */
  skytte?: string;
}

export interface Mellantid {
  /** Senaste punkten täten passerat. */
  punkt: string;
  /** Pågående (senast startade) kvalheat i heat-masstart. */
  heat?: number;
  topp: SplitRow[];
  svenskar: SplitRow[];
}

type Php = ReturnType<typeof unserializePhp>;
type Obj = { [k: string]: Php };
const obj = (v: Php | undefined): Obj => (v && typeof v === "object" ? v : {});

const TOP = 3;

function lastIndex<T>(a: T[], f: (x: T) => boolean): number {
  for (let i = a.length - 1; i >= 0; i--) if (f(a[i])) return i;
  return -1;
}
const OUT = /^(dnf|dns|dsq)$/i;

export function parseFisSplits(xml: string): Mellantid | null {
  const start = xml.indexOf("a:");
  if (start < 0) return null;
  let data: Obj;
  try { data = obj(unserializePhp(xml.slice(start))); } catch { return null; }

  const points = Object.entries(obj(data.racedef))
    .map(([k, v]) => ({ idx: Number(k), def: obj(v) }))
    .filter((p) => p.def[0] === "inter" || p.def[0] === "finish")
    .sort((a, b) => a.idx - b.idx)
    .map((p) => ({
      idx: p.idx,
      label: p.def[0] === "finish" ? "mål" : `${String(p.def[2] ?? "?").replace(".", ",")} km`,
    }));
  const racers = obj(data.racers);
  const result = obj(data.result);
  const bibs = Object.keys(racers).filter((b) => racers[b] && typeof racers[b] === "object");
  const time = (bib: string, idx: number) => {
    const v = obj(result[bib])[String(idx)];
    return typeof v === "number" && v >= 1000 ? v : null; // små tal är bonuspoäng o.d.
  };
  // Heat: åkarna grupperade efter starttid i startlistan (bara om det finns fler än en).
  const startOf = new Map<string, string>();
  for (const s of Object.values(obj(data.startlist))) {
    const e = obj(s);
    if (e[0] != null && typeof e[4] === "string") startOf.set(String(e[0]), e[4]);
  }
  const times = [...new Set(startOf.values())].sort();
  const heatOf = (bib: string) => (times.length > 1 ? times.indexOf(startOf.get(bib) ?? "") + 1 || undefined : undefined);
  const passedIn = (heat: number | undefined | "alla") => points.map((p) =>
    bibs.filter((bib) => heat === "alla" || heatOf(bib) === heat).map((bib) => ({ bib, ms: time(bib, p.idx) }))
      .filter((x): x is { bib: string; ms: number } => x.ms !== null)
      .sort((a, b) => a.ms - b.ms));
  const groups = new Map<number | undefined | "alla", ReturnType<typeof passedIn>>();
  const group = (heat: number | undefined | "alla") => {
    if (!groups.has(heat)) groups.set(heat, passedIn(heat));
    return groups.get(heat)!;
  };
  // Pågående heat = det senast startade som någon passerat en punkt i.
  const heats = times.length > 1 ? times.map((_, i) => i + 1) : [undefined];
  const current = [...heats].reverse().find((h) => group(h).some((list) => list.length > 0));
  if (current === undefined && times.length > 1) return null;
  const passed = group(current);
  const latest = lastIndex(passed, (list) => list.length > 0);
  if (latest < 0) return null;

  const info = (bib: string) => {
    const r = obj(racers[bib]);
    const nation = String(r[4] ?? "");
    return {
      namn: formatName(`${r[2] ?? ""} ${r[3] ?? ""}`.trim(), nation === "SWE") || `Nr ${bib}`,
      nation, status: String(r[7] ?? ""),
    };
  };
  const row = (bib: string, p: number): SplitRow => {
    const heat = heatOf(bib);
    const finish = points[p].label === "mål";
    const list = group(heat && finish ? "alla" : heat)[p];
    const i = list.findIndex((x) => x.bib === bib);
    const leader = list[0].ms;
    const { namn, nation } = info(bib);
    // Delad placering vid samma tid.
    const plac = list.findIndex((x) => x.ms === list[i].ms) + 1;
    const tid = i === 0 || list[i].ms === leader ? fmtTime(list[i].ms) : `+${fmtTime(list[i].ms - leader)}`;
    return { plac, namn, nation, tid, punkt: points[p].label, ...(heat ? { heat } : {}) };
  };

  const topp = passed[latest].slice(0, TOP).map((x) => row(x.bib, latest));
  // Svenskarna: längst fram i loppet först (senare punkt), sedan placering.
  const svenskar = bibs.filter((b) => info(b).nation === "SWE").map((bib) => {
    const { namn, nation, status } = info(bib);
    const heat = heatOf(bib);
    const h = heat ? { heat } : {};
    if (OUT.test(status)) return { k: -2, r: { plac: null, namn, nation, tid: status.toUpperCase(), punkt: null, ...h } };
    const p = lastIndex(group(heat), (list) => list.some((x) => x.bib === bib));
    // Ordning: pågående heat först, sedan avslutade heat, sist de som inte startat.
    const k = p < 0 ? -1 : (heat === current ? 1000 : 0) + p;
    return { k, r: p < 0 ? { plac: null, namn, nation, tid: null, punkt: null, ...h } : row(bib, p) };
  }).sort((a, b) => b.k - a.k || (a.r.heat ?? 0) - (b.r.heat ?? 0) || (a.r.plac ?? Infinity) - (b.r.plac ?? Infinity))
    .map((x) => x.r as SplitRow);
  return { punkt: points[latest].label, ...(current ? { heat: current } : {}), topp, svenskar };
}
