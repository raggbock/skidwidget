import { DateTime } from "luxon";
import { sortRaces, type Race, type RacesPayload } from "./model.js";
import { calendarUrl, parseCalendar, type FisEvent } from "./fis/calendar.js";
import { eventUrl, parseEventRaces } from "./fis/event.js";
import { parseStartList, raceUrl, type StartList } from "./fis/startlist.js";
import {
  competitionsUrl, competitionToRace, eventsUrl, ibuSeasonId, parseCompetitions, parseEvents,
  parseIbuStartList, resultsUrl,
} from "./ibu/api.js";
import { applyTv, type TvRules } from "./tv.js";
import { buildStandings } from "./standings.js";

export type Fetcher = (url: string) => Promise<string>;

const ZONE = "Europe/Stockholm";
/** 6 veckor: täcker juluppehållet och ger alltid nästa tävlingshelg. Startlistor hämtas bara inom 48 h. */
const WINDOW_DAYS = 42;
const STARTLIST_HOURS = 48;
const CALENDARS = ["WC", "WSC", "OWG"] as const;
const SERIE: Record<string, string> = { WC: "Världscupen", SWC: "Tour de Ski", WSC: "VM", OWG: "OS" };
const KLASS = { W: "Damer", M: "Herrar", X: "Mixed" } as const;

export function isErrorPage(html: string): boolean {
  return /<title>\s*Error\s*<\/title>/i.test(html) || /An error occurred\./.test(html);
}

export const userAgent = "skidwidget/1.0 (personal use)";

export const httpFetch: Fetcher = async (url) => {
  const res = await fetch(url, { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  const html = await res.text();
  if (isErrorPage(html)) throw new Error(`Felsida från FIS ${url}`);
  return html;
};

const GREN: [RegExp, string][] = [
  [/\bMass Start\b/i, "masstart"],
  [/\bInterval Start\b/i, "intervallstart"],
  [/\bPursuit\b/i, "jaktstart"],
  [/\bTeam Sprint\b/i, "lagsprint"],
  [/\bSprint Qualification\b/i, "sprint kval"],
  [/\bSprint Final\b/i, "sprint final"],
  [/\bSprint\b/i, "sprint"],
  [/\bSkiathlon\b/i, "skiathlon"],
  [/\bRelay\b/i, "stafett"],
  [/\bFree\b/i, "fri stil"],
  [/\bClassic\b/i, "klassiskt"],
  [/\s*C\/F\b/i, ""],
];

/** "20km Mass Start Free" → "20 km masstart fri stil". Okänt lämnas oförändrat. */
export function svGren(en: string): string {
  let s = en;
  let changed = false;
  for (const [re, sv] of GREN) {
    if (re.test(s)) { s = s.replace(re, sv); changed = true; }
  }
  if (!changed) return en;
  s = s.replace(/(\d+)\.(\d+)/g, "$1,$2").replace(/(\d)km\b/g, "$1 km").replace(/\s+/g, " ").trim();
  return s;
}

function seasonFor(now: DateTime): number {
  return now.month >= 7 ? now.year + 1 : now.year;
}

interface Window {
  today: DateTime;
  lastDay: string;
  inWindow: (r: Race) => boolean;
}

async function fisRaces(now: Date, local: DateTime, w: Window, fetch: Fetcher, rules: TvRules): Promise<Race[]> {
  const season = seasonFor(local);
  const events: FisEvent[] = [];
  for (const cat of CALENDARS) {
    const html = await fetch(calendarUrl(season, cat));
    const parsed = parseCalendar(html);
    if (cat === "WC" && parsed.length === 0 && html.length > 10_000) {
      throw new Error("FIS-kalendern gav 0 tävlingar – sidans struktur kan ha ändrats");
    }
    events.push(...parsed);
  }
  const seenEvents = new Set<string>();
  const relevant = events.filter((e) => {
    if (seenEvents.has(e.eventId) || e.land === "FIS") return false;
    seenEvents.add(e.eventId);
    return e.datumTill >= w.today.toISODate()! && e.datumFran <= w.lastDay;
  });

  const races = new Map<string, Race>();
  for (const ev of relevant) {
    const html = await fetch(eventUrl(ev.eventId, season));
    const parsed = parseEventRaces(html);
    if (parsed.length === 0 && html.length > 10_000) {
      throw new Error(`FIS-tävlingen ${ev.ort} gav 0 lopp – sidans struktur kan ha ändrats`);
    }
    for (const fr of parsed) {
      const id = `fis-${fr.raceId}`;
      if (fr.installt || races.has(id)) continue;
      // FIS har ibland nattstarter som uppenbarligen är fel (Les Rousses 02:15) – visa då bara dagen.
      const nattstart = fr.start !== null &&
        DateTime.fromISO(fr.start, { zone: ZONE }).hour < NIGHT_END_HOUR;
      const race: Race = {
        id, sport: "langd", serie: SERIE[ev.kategori] ?? ev.kategori,
        ort: ev.ort, land: ev.land, gren: svGren(fr.gren), klass: KLASS[fr.kon],
        start: fr.start ?? DateTime.fromISO(fr.datum, { zone: ZONE }).toUTC().toISO()!,
        startTidKand: fr.start !== null && !nattstart,
        svenskar: [], startlistaKlar: false, tv: null, tvSakerhet: null,
        kalla: raceUrl(fr.raceId),
      };
      if (w.inWindow(race)) races.set(id, applyTv(race, rules));
    }
  }
  const heats = new Map<string, number>();
  await attachStartLists([...races.values()], now, (r) => fetch(r.kalla).then(parseStartList).then((sl) => {
    heats.set(r.id, sl.heats ?? 0);
    return sl;
  }));
  estimateHeatTimes([...races.values()], heats);
  return [...races.values()];
}

async function ibuRaces(now: Date, w: Window, fetch: Fetcher, rules: TvRules): Promise<Race[]> {
  const events = parseEvents(await fetch(eventsUrl(ibuSeasonId(now))));
  const fromIso = w.today.toUTC().toISO()!;
  const toIso = w.today.plus({ days: WINDOW_DAYS + 1 }).toUTC().toISO()!;
  const relevant = events.filter((e) => e.till >= fromIso && e.fran < toIso);
  const races: Race[] = [];
  for (const ev of relevant) {
    for (const c of parseCompetitions(await fetch(competitionsUrl(ev.eventId)))) {
      const race = competitionToRace(c, ev);
      if (race && w.inWindow(race)) races.push(applyTv(race, rules));
    }
  }
  await attachStartLists(races, now, (r) =>
    fetch(resultsUrl(r.id.replace(/^ibu-/, ""))).then(parseIbuStartList));
  return races;
}

/** Startlistor hämtas för lopp inom [-24 h, +48 h]; ett misslyckat lopp stoppar inte resten. */
async function attachStartLists(races: Race[], now: Date, load: (r: Race) => Promise<StartList>) {
  const nowMs = now.getTime();
  for (const race of races) {
    const diffH = (Date.parse(race.start) - nowMs) / 3_600_000;
    if (diffH > STARTLIST_HOURS || diffH < -24) continue;
    try {
      const sl = await load(race);
      race.startlistaKlar = sl.publicerad;
      race.svenskar = sl.svenskar;
    } catch {
      // Startlistan kan saknas tillfälligt – loppet visas ändå.
    }
  }
}

const NIGHT_END_HOUR = 6;
const HEAT_DEFAULT_MS = 4 * 60_000;
const HEAT_MIN_MS = 2.5 * 60_000;
const HEAT_MAX_MS = 6 * 60_000;

/**
 * Ungefärlig start för varje svensks kvartsfinal. FIS anger bara när första heatet går.
 * Kör andra könet sin sprintfinal samma dag på samma ort, delas tiden mellan starterna
 * på det första könets heat (om det ger högst 6 min); annars ~4 min mellan heaten.
 */
export function estimateHeatTimes(races: Race[], heats: Map<string, number>): void {
  for (const r of races) {
    const n = heats.get(r.id) ?? 0;
    if (!n || !r.startTidKand) continue;
    const start = Date.parse(r.start);
    const other = races.find((o) => o !== r && o.ort === r.ort && o.gren === r.gren &&
      o.klass !== r.klass && o.startTidKand && o.start.slice(0, 10) === r.start.slice(0, 10));
    let step = HEAT_DEFAULT_MS;
    if (other) {
      const first = Date.parse(other.start) > start ? r : other;
      const firstN = heats.get(first.id) ?? 0;
      const gap = firstN ? Math.abs(Date.parse(other.start) - start) / firstN : 0;
      // Ett långt uppehåll mellan könen säger inget om heatintervallet.
      if (gap && gap <= HEAT_MAX_MS) step = Math.max(HEAT_MIN_MS, gap);
    }
    for (const a of r.svenskar) {
      if (a.heat) a.heatTid = new Date(Math.round((start + (a.heat - 1) * step) / 60_000) * 60_000).toISOString();
    }
  }
}

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function buildPayload(
  now: Date, fetch: Fetcher, rules: TvRules, previous: RacesPayload | null,
): Promise<RacesPayload> {
  const local = DateTime.fromJSDate(now, { zone: ZONE });
  const today = local.startOf("day");
  const fromIso = today.toUTC().toISO()!;
  const toIso = today.plus({ days: WINDOW_DAYS + 1 }).toUTC().toISO()!;
  const w: Window = {
    today,
    lastDay: today.plus({ days: WINDOW_DAYS }).toISODate()!,
    inWindow: (r) => r.start >= fromIso && r.start < toIso,
  };

  // Varje källa felar för sig: vid fel behålls föregående lopp för just den sporten.
  const sources: { key: "fis" | "ibu"; sport: Race["sport"]; run: () => Promise<Race[]> }[] = [
    { key: "fis", sport: "langd", run: () => fisRaces(now, local, w, fetch, rules) },
    { key: "ibu", sport: "skidskytte", run: () => ibuRaces(now, w, fetch, rules) },
  ];
  const races: Race[] = [];
  const fel: RacesPayload["fel"] = {};
  for (const src of sources) {
    try {
      races.push(...(await src.run()));
    } catch (e) {
      fel[src.key] = errorMessage(e);
      races.push(...(previous?.races ?? []).filter((r) => r.sport === src.sport && w.inWindow(r)));
    }
  }
  const anyOk = Object.keys(fel).length < sources.length;
  return {
    uppdaterad: anyOk ? now.toISOString() : previous?.uppdaterad ?? null,
    races: sortRaces(races),
    fel,
    stallning: await buildStandings(now, fetch, previous?.stallning),
  };
}
