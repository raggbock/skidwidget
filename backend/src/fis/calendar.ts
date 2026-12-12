import * as cheerio from "cheerio";

export type FisKategori = "WC" | "WSC" | "OWG" | "SWC";

export interface FisEvent {
  eventId: string;
  ort: string;
  land: string;
  kategori: FisKategori;
  datumFran: string; // yyyy-mm-dd
  datumTill: string;
}

const KATEGORIER: FisKategori[] = ["WC", "WSC", "OWG", "SWC"];
const MONTHS: Record<string, string> = {
  Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
  Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12",
};

export function calendarUrl(season: number, category: string): string {
  return `https://www.fis-ski.com/DB/cross-country/calendar-results.html?sectorcode=CC&seasoncode=${season}&categorycode=${category}`;
}

/** "27-29 Nov 2026" | "16 Mar 2027" | "28 Feb-02 Mar 2027" | "30 Dec 2026-01 Jan 2027" */
export function parseDateRange(text: string): [string, string] | null {
  const t = text.replace(/\s+/g, " ").trim();
  const m = t.match(/^(\d{1,2})(?: (\w{3}))?(?: (\d{4}))?(?:\s*-\s*(\d{1,2}) (\w{3}))? (\d{4})$/)
    ?? t.match(/^(\d{1,2}) (\w{3}) (\d{4})$/);
  if (!m) return null;
  const pad = (d: string) => d.padStart(2, "0");
  if (m.length === 4) {
    const d = `${m[3]}-${MONTHS[m[2]]}-${pad(m[1])}`;
    return [d, d];
  }
  const [, d1, mon1, y1, d2, mon2, y2] = m;
  if (!d2) {
    // "16 Mar 2027"
    const d = `${y2}-${MONTHS[mon1!]}-${pad(d1)}`;
    return [d, d];
  }
  const endMon = MONTHS[mon2!];
  const startMon = mon1 ? MONTHS[mon1] : endMon;
  const startYear = y1 ?? y2;
  return [`${startYear}-${startMon}-${pad(d1)}`, `${y2}-${endMon}-${pad(d2)}`];
}

export function parseCalendar(html: string): FisEvent[] {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const out: FisEvent[] = [];
  $("a.g-lg-4[href*='eventid=']").each((_, dateEl) => {
    const href = $(dateEl).attr("href") ?? "";
    const eventId = href.match(/eventid=(\d+)/)?.[1];
    if (!eventId || seen.has(eventId)) return;
    const row = $(dateEl).closest(".g-row");
    const range = parseDateRange($(dateEl).text());
    const ort = row.find("a.hidden-sm-down .font_md_large").first().text().trim();
    const land = row.find(".country__name-short").first().text().trim();
    const katText = row.find("a.g-sm-6.hidden-xs .clip").first().text().trim();
    const kategori = katText.split(/[^A-Z]/)[0] as FisKategori;
    if (!range || !ort || !KATEGORIER.includes(kategori)) return;
    seen.add(eventId);
    out.push({ eventId, ort, land, kategori, datumFran: range[0], datumTill: range[1] });
  });
  return out;
}
