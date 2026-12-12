// Liveresultat för ett lopp: topp 3 + svenskarna. Hämtas på begäran av webbsidan.
import * as cheerio from "cheerio";
import { formatName } from "./fis/startlist.js";
import type { Omgang } from "./fis/sprintlive.js";
import type { Mellantid } from "./fis/splits.js";

export interface LiveRow {
  plac: number | null;
  namn: string;
  nation: string;
  tid: string | null;
  efter: string | null;
  skytte: string | null;
}

export interface LiveResult {
  /** vantar = inga resultat än, live = pågår, klart = slutresultat. */
  status: "vantar" | "live" | "klart";
  topp: LiveRow[];
  svenskar: LiveRow[];
  /** Länk till arrangörens egen livevy (FIS), när vi inte kan visa liveläget själva. */
  liveUrl: string | null;
  /** Sprintfinal: varje omgång och heat ur FIS livetiming. */
  omgangar?: Omgang[];
  /** Övriga längdlopp under loppet: läget vid senaste mellantiden ur FIS livetiming. */
  mellantid?: Mellantid;
}

const TOP = 3;
const EMPTY: LiveResult = { status: "vantar", topp: [], svenskar: [], liveUrl: null };

function pick(rows: LiveRow[], status: LiveResult["status"], liveUrl: string | null = null): LiveResult {
  const ranked = rows.filter((r) => r.plac !== null);
  return {
    status,
    topp: ranked.slice(0, TOP),
    svenskar: rows.filter((r) => r.nation === "SWE"),
    liveUrl,
  };
}

const teamName = (raw: string) =>
  raw.trim().toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, p, c) => p + c.toUpperCase());

interface IbuRow {
  ResultOrder: number; Rank: string | null; IsTeam: boolean; Leg: number | null; Name: string; Nat: string;
  TotalTime: string | null; Result: string | null; Behind: string | null; Shootings: string | null; IRM: string | null;
}

/** IBU:s Results-svar uppdateras löpande under loppet (Competition.IsLive). */
export function parseIbuLive(text: string): LiveResult {
  let data: { IsResult?: boolean; Competition?: { IsLive?: boolean }; Results?: IbuRow[] };
  try { data = JSON.parse(text); } catch { return EMPTY; }
  const live = data.Competition?.IsLive === true;
  if (!live && !data.IsResult) return EMPTY;
  const rows = (data.Results ?? [])
    .filter((r) => !r.Leg) // stafett: bara lagraden, inte varje sträcka
    .sort((a, b) => a.ResultOrder - b.ResultOrder)
    .map((r): LiveRow => {
      const plac = parseInt(r.Rank ?? "", 10);
      return {
        plac: Number.isNaN(plac) ? null : plac,
        namn: r.IsTeam ? teamName(r.Name) : formatName(r.Name, r.Nat === "SWE"),
        nation: r.Nat,
        tid: r.IRM ?? r.TotalTime ?? null,
        efter: r.Behind && r.Behind !== "0.0" ? r.Behind : null,
        skytte: r.Shootings || null,
      };
    });
  if (live && !rows.some((r) => r.plac !== null)) return { ...EMPTY, status: "live" };
  return pick(rows, live ? "live" : "klart");
}

/**
 * FIS resultatsida: slutresultat när loppet är klart, annars bara länken till FIS livetiming.
 * Lagtävlingar: nationen står på lagraden; lagets åkare följer på egna rader.
 */
export function parseFisLive(html: string, started: boolean): LiveResult {
  const $ = cheerio.load(html);
  const liveUrl = $('a[href^="https://live.fis-ski.com/"]').first().attr("href") ?? null;
  const rows: LiveRow[] = [];
  // Sprintfinalens resultat har bara placering (ingen tid) och grupperas per utslagningsomgång,
  // med finalisterna under "Final - Heat 1". Startlistor (även lagsprintens) saknar den rubriken.
  const isResult = $(".thead").toArray().some((e) => /^\s*Final - Heat \d/.test($(e).text()));
  $("a.table-row").each((_, el) => {
    const row = $(el);
    const isAthlete = row.find(".athlete-name").length > 0;
    if (isAthlete && row.hasClass("table-row_theme_additional")) return; // lagmedlem
    const tid = row.find(".justify-right.blue.bold").first().text().trim();
    const plac = parseInt(row.find(".justify-right.bold").first().text().trim(), 10);
    if (!tid && !(isResult && !Number.isNaN(plac))) return;
    const nation = row.find(".country__name-short").first().text().trim();
    const namn = isAthlete
      ? formatName(row.find(".athlete-name").first().text(), nation === "SWE")
      : teamName(row.find(".g-lg-14, .g-lg-12").first().text());
    rows.push({ plac: Number.isNaN(plac) ? null : plac, namn, nation, tid: tid || null, efter: null, skytte: null });
  });
  if (rows.length === 0) return { ...EMPTY, status: started ? "live" : "vantar", liveUrl };
  // Avstånd till ledaren räknas ut från tiderna (FIS visar det inte i tabellen).
  const leader = toSeconds(rows[0].tid);
  for (const r of rows.slice(1)) {
    const t = toSeconds(r.tid);
    if (leader !== null && t !== null) r.efter = `+${formatDiff(t - leader)}`;
  }
  return pick(rows, "klart", liveUrl);
}

function toSeconds(t: string | null): number | null {
  if (!t || !/^\d+(:\d+){0,2}(\.\d+)?$/.test(t)) return null;
  return t.split(":").reduce((acc, p) => acc * 60 + parseFloat(p), 0);
}

function formatDiff(s: number): string {
  const m = Math.floor(s / 60);
  const rest = (s - m * 60).toFixed(1);
  return m > 0 ? `${m}:${rest.padStart(4, "0")}` : rest;
}
