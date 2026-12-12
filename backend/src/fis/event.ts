import * as cheerio from "cheerio";

export interface FisRace {
  raceId: string;
  datum: string;          // yyyy-mm-dd, lokalt på orten
  start: string | null;   // ISO UTC, null om klockslag saknas
  gren: string;
  kategori: string;       // WC, SPWQ, TSPQ, WSC, ...
  kon: "W" | "M" | "X";
  installt: boolean;
}

export function eventUrl(eventId: string, season: number): string {
  return `https://www.fis-ski.com/DB/general/event-details.html?sectorcode=CC&eventid=${eventId}&seasoncode=${season}`;
}

export function parseEventRaces(html: string): FisRace[] {
  const $ = cheerio.load(html);
  const out: FisRace[] = [];
  const seen = new Set<string>();
  $("div.table-row.reset-padding").each((_, el) => {
    const row = $(el);
    const raceId = row.find("a[href*='raceid=']").first().attr("href")?.match(/raceid=(\d+)/)?.[1];
    if (!raceId || seen.has(raceId)) return;
    const tz = row.find(".timezone-time").first();
    // Innan FIS satt starttider finns bara .timezone-date (ingen .timezone-time).
    const datum = tz.attr("data-date") ?? row.find(".timezone-date").first().attr("data-date") ?? "";
    const time = (tz.attr("data-time") ?? "").trim();
    const iso = tz.attr("data-iso-date");
    const mobile = row.find("a.hidden-md-up").first();
    const gren = mobile.find(".clip").first().text().trim();
    const kategori = mobile.find(".g-xs-12.justify-left").first().text().trim();
    const kon = mobile.find(".gender__item").first().text().trim() as FisRace["kon"];
    if (!datum || !gren || !["W", "M", "X"].includes(kon)) return;
    const installt = row.find(".status__item_selected[title^='Cancel']").length > 0;
    const start = time && iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toISOString() : null;
    seen.add(raceId);
    out.push({ raceId, datum, start, gren, kategori, kon, installt });
  });
  return out;
}
