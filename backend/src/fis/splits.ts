// Mellantider under ett pågående längdlopp ur FIS livetiming (live.fis-ski.com/cc-XXXX/main.xml).
//   racedef[i]     – [typ, nr, km]; typ "inter" eller "finish" ("bonuspoint" = bonuspoäng, hoppas över)
//   result[bib][i] – åkarens tid i ms vid punkt i (tid sedan start, även i intervallstart)
//   racers[bib]    – [fiskod, nummerlapp, EFTERNAMN, Förnamn, nation, färg, –, status, …]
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
}

export interface Mellantid {
  /** Senaste punkten täten passerat. */
  punkt: string;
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
  const passed = points.map((p) =>
    bibs.map((bib) => ({ bib, ms: time(bib, p.idx) }))
      .filter((x): x is { bib: string; ms: number } => x.ms !== null)
      .sort((a, b) => a.ms - b.ms));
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
    const list = passed[p];
    const i = list.findIndex((x) => x.bib === bib);
    const leader = list[0].ms;
    const { namn, nation } = info(bib);
    // Delad placering vid samma tid.
    const plac = list.findIndex((x) => x.ms === list[i].ms) + 1;
    return { plac, namn, nation, tid: i === 0 || list[i].ms === leader ? fmtTime(list[i].ms) : `+${fmtTime(list[i].ms - leader)}`, punkt: points[p].label };
  };

  const topp = passed[latest].slice(0, TOP).map((x) => row(x.bib, latest));
  // Svenskarna: längst fram i loppet först (senare punkt), sedan placering.
  const svenskar = bibs.filter((b) => info(b).nation === "SWE").map((bib) => {
    const { namn, nation, status } = info(bib);
    if (OUT.test(status)) return { p: -2, r: { plac: null, namn, nation, tid: status.toUpperCase(), punkt: null } };
    const p = lastIndex(passed, (list) => list.some((x) => x.bib === bib));
    return { p, r: p < 0 ? { plac: null, namn, nation, tid: null, punkt: null } : row(bib, p) };
  }).sort((a, b) => b.p - a.p || (a.r.plac ?? Infinity) - (b.r.plac ?? Infinity)).map((x) => x.r as SplitRow);
  return { punkt: points[latest].label, topp, svenskar };
}
