// IBU-data via bw.biathlonresults.com (samma öppna API som biathlonworld.com använder, ingen nyckel).
// Se docs/biathlon-spike.md för bakgrund, risker och användarvillkor.
import type { Athlete, Race } from "../model.js";
import { formatName, type StartList } from "../fis/startlist.js";

export const IBU_BASE = "https://bw.biathlonresults.com/modules/sportapi/api";
const CALENDAR_PAGE = "https://www.biathlonworld.com/calendar";

export const eventsUrl = (seasonId: string) => `${IBU_BASE}/Events?SeasonId=${seasonId}&Level=1`;
export const competitionsUrl = (eventId: string) => `${IBU_BASE}/Competitions?EventId=${eventId}`;
export const resultsUrl = (raceId: string) => `${IBU_BASE}/Results?RaceId=${raceId}`;

// Färska resultat: bw-värden ovan släpar under och direkt efter loppet (visade "Running" utan
// placeringar när loppet redan var i mål). biathlonresults.com:s egen webbsida använder samma API
// på www med en nyckel som skickas till alla besökare (står i sidans JS). Kan bytas av IBU –
// då faller liveFor tillbaka på bw. IBU_APIKEY i miljön går före.
const IBU_FRESH_BASE = "https://www.biathlonresults.com/modules/sportapi/api";
const IBU_SITE_KEY = "88a3ac6f-84c0-4e2d-a500-535f77e73875";
export const freshResultsUrl = (raceId: string) => `${IBU_FRESH_BASE}/Results?RaceId=${raceId}`;

export async function ibuFreshFetch(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { apikey: process.env.IBU_APIKEY || IBU_SITE_KEY, Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.text();
}

/** Säsongen börjar i juli: nov 2026 → "2627". */
export function ibuSeasonId(now: Date): string {
  const y = now.getUTCFullYear();
  const start = now.getUTCMonth() >= 6 ? y : y - 1;
  const yy = (n: number) => String(n % 100).padStart(2, "0");
  return `${yy(start)}${yy(start + 1)}`;
}

export interface IbuEvent {
  eventId: string;
  ort: string;
  land: string;
  fran: string; // ISO UTC
  till: string;
  serie: string;
}

export interface IbuCompetition {
  RaceId: string;
  StartTime: string;
  catId: string;
  DisciplineId: string;
  km: string;
  StatusId: number;
  StatusText: string;
  Description?: string;
}

interface IbuResultRow {
  Bib: string | null;
  Name: string;
  Nat: string | null;
  Leg: number | null;
}

function parseArray<T>(text: string, what: string): T[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`IBU ${what}: svaret var inte JSON`);
  }
  if (!Array.isArray(data)) throw new Error(`IBU ${what}: oväntat svar`);
  return data as T[];
}

export function parseEvents(text: string): IbuEvent[] {
  return parseArray<Record<string, string>>(text, "Events").map((e) => ({
    eventId: e.EventId,
    ort: e.ShortDescription,
    land: e.Nat,
    fran: e.StartDate,
    till: e.EndDate,
    serie: e.EventClassificationId === "BTSWRLCH" ? "VM" : "Världscupen",
  }));
}

export function parseCompetitions(text: string): IbuCompetition[] {
  return parseArray<IbuCompetition>(text, "Competitions");
}

const DISCIPLINE: Record<string, string> = {
  SP: "sprint", PU: "jaktstart", IN: "distans", MS: "masstart", RL: "stafett", SR: "singelmixed",
};
const KLASS: Record<string, Race["klass"]> = { SW: "Damer", SM: "Herrar", MX: "Mixed" };

export function ibuGren(disciplineId: string, km: string): string {
  const dist = `${km.replace(/\./g, ",")} km`;
  const disc = DISCIPLINE[disciplineId];
  return disc ? `${dist} ${disc}` : dist;
}

export function competitionToRace(c: IbuCompetition, ev: IbuEvent): Race | null {
  if (/cancel/i.test(c.StatusText) || !KLASS[c.catId]) return null;
  const start = Date.parse(c.StartTime);
  if (Number.isNaN(start)) return null;
  return {
    id: `ibu-${c.RaceId}`,
    sport: "skidskytte",
    serie: ev.serie,
    ort: ev.ort,
    land: ev.land,
    gren: ibuGren(c.DisciplineId, c.km),
    klass: KLASS[c.catId],
    start: new Date(start).toISOString(),
    startTidKand: true,
    svenskar: [],
    startlistaKlar: false,
    tv: null,
    tvSakerhet: null,
    kalla: CALENDAR_PAGE,
  };
}

/** IBU skriver namn som FIS: "OEBERG Elvira" → "Elvira Öberg". */
export const formatIbuName = formatName;

export function parseIbuStartList(text: string): StartList {
  let data: { Results?: IbuResultRow[] };
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("IBU Results: svaret var inte JSON");
  }
  const rows = data.Results ?? [];
  if (rows.length === 0) return { publicerad: false, svenskar: [] };
  const svenskar: Athlete[] = rows
    .filter((r) => r.Nat === "SWE" && r.Leg !== 0)
    .map((r) => {
      const bib = parseInt(r.Bib ?? "", 10);
      return { namn: formatIbuName(r.Name), startnr: Number.isNaN(bib) ? null : bib };
    });
  return { publicerad: true, svenskar };
}
