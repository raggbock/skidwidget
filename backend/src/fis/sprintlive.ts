// Sprintfinalens heat ur FIS livetiming (live.fis-ski.com/cc-XXXX/main.xml).
// Filen är PHP-serialiserad data, inbäddad i <lt>…</lt>:
//   tabrunsprec[i]  – avslutade omgångar (0 = kvartsfinal, 1 = semifinal); plats heat*10+n
//                     = [nummerlapp, q/nq/lucky, tid i ms, EFTERNAMN, Förnamn, status]
//   startlist       – pågående omgång, samma platser = [nummerlapp, status, …]
//   result[bib][0]  – tid i ms i pågående omgång
//   racers[bib]     – [fiskod, nummerlapp, EFTERNAMN, Förnamn, nation, …]
//   runno[0]        – pågående omgång, 1-baserad
import { formatName } from "./startlist.js";

export interface HeatRow {
  plac: number | null;
  namn: string;
  nation: string;
  /** Vinnarens tid ("2:43.6"), övrigas avstånd ("+1.5"), eller DNF/DNS/DSQ. */
  tid: string | null;
  /** Gick vidare till nästa omgång; null i pågående omgång. */
  vidare: boolean | null;
}

export interface Heat { nr: number; akare: HeatRow[] }

export interface Omgang {
  namn: string;
  heat: Heat[];
  /** Omgången pågår: alla i den har inte gått i mål. */
  pagar: boolean;
}

const RUN_NAMES = ["Kvartsfinal", "Semifinal", "Final"];

/** URL till datafilen bredvid FIS livesida; bara live.fis-ski.com accepteras. */
export function sprintDataUrl(liveUrl: string): string | null {
  try {
    const u = new URL("main.xml", liveUrl);
    return u.protocol === "https:" && u.hostname === "live.fis-ski.com" ? u.href : null;
  } catch {
    return null;
  }
}

type Php = null | boolean | number | string | { [k: string]: Php };

/** Minimal PHP unserialize (N, b, i, d, s, a). Stränglängder räknas i UTF-8-byte. */
export function unserializePhp(s: string): Php {
  let i = 0;
  const num = (end: string) => {
    const e = s.indexOf(end, i);
    if (e < 0) throw new Error("trasig data");
    const v = s.slice(i, e);
    i = e + 1;
    return v;
  };
  const read = (): Php => {
    const t = s[i];
    i += 2;
    if (t === "N") return null;
    if (t === "b") return num(";") === "1";
    if (t === "i" || t === "d") return Number(num(";"));
    if (t === "s") {
      const len = Number(num(":"));
      i += 1; // "
      let bytes = 0, j = i;
      while (bytes < len && j < s.length) {
        const cp = s.codePointAt(j)!;
        bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
        j += cp > 0xffff ? 2 : 1;
      }
      const v = s.slice(i, j);
      i = j + 2; // ";
      return v;
    }
    if (t === "a") {
      const n = Number(num(":"));
      i += 1; // {
      const o: { [k: string]: Php } = {};
      for (let k = 0; k < n; k++) {
        const key = read();
        o[String(key)] = read();
      }
      i += 1; // }
      return o;
    }
    throw new Error(`okänd typ ${t}`);
  };
  return read();
}

type Obj = { [k: string]: Php };
const obj = (v: Php | undefined): Obj => (v && typeof v === "object" ? v : {});
const numOrNull = (v: Php | undefined) => (typeof v === "number" && v > 0 ? v : null);

interface Slot { heat: number; bib: number; ms: number | null; status: string }

function slots(run: Obj, entry: (v: Obj) => Omit<Slot, "heat">): Slot[] {
  return Object.entries(run)
    .filter(([, v]) => v && typeof v === "object")
    .map(([k, v]) => ({ heat: Math.floor(Number(k) / 10), ...entry(v as Obj) }))
    .filter((s) => s.heat > 0 && s.bib > 0);
}

export function fmtTime(ms: number): string {
  const s = Math.round(ms / 100) / 10;
  const m = Math.floor(s / 60);
  const rest = (s - m * 60).toFixed(1);
  return m > 0 ? `${m}:${rest.padStart(4, "0")}` : rest;
}

const fmtDiff = (ms: number) => `+${fmtTime(ms)}`;

export function parseSprintLive(xml: string): Omgang[] {
  const start = xml.indexOf("a:");
  if (start < 0) return [];
  let data: Obj;
  try { data = obj(unserializePhp(xml.slice(start))); } catch { return []; }

  const racers = obj(data.racers);
  const prev = obj(data.tabrunsprec);
  const runs: Slot[][] = Object.keys(prev)
    .sort((a, b) => Number(a) - Number(b))
    .map((k) => slots(obj(prev[k]), (v) => ({
      bib: Number(v[0]), ms: numOrNull(v[2]), status: String(v[5] ?? ""),
    })));
  const result = obj(data.result);
  const current = slots(obj(data.startlist), (v) => ({
    bib: Number(v[0]), ms: numOrNull(obj(result[String(v[0])])[0]), status: String(v[1] ?? ""),
  }));
  if (current.length) runs.push(current);
  if (runs.length === 0 || runs.length > RUN_NAMES.length) return [];

  return runs.map((run, idx) => {
    const isCurrent = current.length > 0 && idx === runs.length - 1;
    const next = new Set((runs[idx + 1] ?? []).map((s) => s.bib));
    const heatNrs = [...new Set(run.map((s) => s.heat))].sort((a, b) => a - b);
    let pagar = false;
    const heat = heatNrs.map((nr): Heat => {
      const inHeat = run.filter((s) => s.heat === nr)
        .sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity) || a.bib - b.bib);
      const leader = inHeat[0]?.ms ?? null;
      let plac = 0;
      const akare = inHeat.map((s): HeatRow => {
        const r = obj(racers[String(s.bib)]);
        const out = /^(dnf|dns|dsq)$/i.test(s.status);
        if (s.ms === null && !out) pagar = true;
        return {
          plac: s.ms !== null && !out ? ++plac : null,
          namn: formatName(`${r[2] ?? ""} ${r[3] ?? ""}`.trim(), r[4] === "SWE") || `Nr ${s.bib}`,
          nation: String(r[4] ?? ""),
          tid: out ? s.status.toUpperCase()
            : s.ms === null ? null
            : s.ms === leader ? fmtTime(s.ms) : fmtDiff(s.ms - (leader as number)),
          vidare: isCurrent ? null : next.has(s.bib),
        };
      });
      return { nr, akare };
    });
    return { namn: RUN_NAMES[idx], heat, pagar: isCurrent && pagar };
  });
}
