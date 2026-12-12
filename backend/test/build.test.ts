import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { buildPayload, svGren, isErrorPage, type Fetcher } from "../src/build.js";
import { calendarUrl } from "../src/fis/calendar.js";
import { eventUrl } from "../src/fis/event.js";
import { raceUrl } from "../src/fis/startlist.js";
import { eventsUrl, competitionsUrl, resultsUrl, IBU_BASE } from "../src/ibu/api.js";
import type { RacesPayload } from "../src/model.js";
import type { TvRules } from "../src/tv.js";

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");
const EMPTY_PAGE = "<html><body><div class='table__body'></div></body></html>";
const noRules: TvRules = { serier: [], lopp: [] };

function fakeFetcher(overrides: Record<string, string> = {}): Fetcher & { calls: string[] } {
  const pages: Record<string, string> = {
    [calendarUrl(2027, "WC")]: fx("fis-calendar-wc-2027.html"),
    [eventUrl("63002", 2027)]: fx("fis-event-63002.html"),
    [raceUrl("52084")]: fx("fis-race-52084.html"),
    [eventsUrl("2627")]: fx("ibu-events-2627.json"),
    [competitionsUrl("BT2627SWRLCP02")]: fx("ibu-competitions-cp02.json"),
    ...overrides,
  };
  const calls: string[] = [];
  const f = (async (url: string) => {
    calls.push(url);
    if (url in pages) return pages[url];
    if (url.startsWith(`${IBU_BASE}/Competitions`)) return "[]";
    if (url.startsWith(`${IBU_BASE}/Results`)) return '{"Results":[]}';
    return EMPTY_PAGE;
  }) as Fetcher & { calls: string[] };
  f.calls = calls;
  return f;
}

describe("buildPayload", () => {
  it("includes Ruka men's 20km on race day with UTC start and series", async () => {
    const p = await buildPayload(new Date("2026-11-29T06:00:00Z"), fakeFetcher(), noRules, null);
    const r = p.races.find((x) => x.id === "fis-52091");
    expect(r).toMatchObject({
      start: "2026-11-29T09:00:00.000Z", startTidKand: true, serie: "Världscupen",
      ort: "Ruka", land: "FIN", klass: "Herrar", sport: "langd", gren: "20 km masstart fri stil",
      kalla: raceUrl("52091"),
    });
    expect(new Set(p.races.map((x) => x.id)).size).toBe(p.races.length);
    expect(p.uppdaterad).toBe("2026-11-29T06:00:00.000Z");
    expect(p.fel).toEqual({});
  });

  it("includes sprint qualification as its own row", async () => {
    const p = await buildPayload(new Date("2026-11-28T06:00:00Z"), fakeFetcher(), noRules, null);
    expect(p.races.find((x) => x.id === "fis-52086")).toMatchObject({
      start: "2026-11-28T07:45:00.000Z", serie: "Världscupen", klass: "Damer",
    });
  });

  it("excludes races before today and after +42 days (Stockholm)", async () => {
    const p = await buildPayload(new Date("2026-11-29T06:00:00Z"), fakeFetcher(), noRules, null);
    expect(p.races.every((r) => r.start >= "2026-11-28T23:00:00.000Z")).toBe(true);
    expect(p.races.some((r) => r.id === "fis-52084")).toBe(false); // 27 nov
    const late = await buildPayload(new Date("2026-10-15T06:00:00Z"), fakeFetcher(), noRules, null);
    expect(late.races.some((r) => r.id === "fis-52091")).toBe(false); // 29 nov > 15 okt + 42
    const early = await buildPayload(new Date("2026-10-20T06:00:00Z"), fakeFetcher(), noRules, null);
    expect(early.races.some((r) => r.id === "fis-52091")).toBe(true); // 29 nov ≤ 20 okt + 42
  });

  it("attaches Swedes from start list for races within 48h", async () => {
    const p = await buildPayload(new Date("2026-11-26T12:00:00Z"), fakeFetcher(), noRules, null);
    const r = p.races.find((x) => x.id === "fis-52084")!;
    expect(r.startlistaKlar).toBe(true);
    expect(r.svenskar).toContainEqual({ namn: "Ebba Andersson", startnr: 40 });
    const far = p.races.find((x) => x.id === "fis-52091")!; // > 48h bort
    expect(far.startlistaKlar).toBe(false);
  });

  it("applies tv rules", async () => {
    const rules: TvRules = { serier: [{ sport: "langd", serie: "Världscupen", tv: [{ kanal: "K", stream: null }], kalla: "x" }], lopp: [] };
    const p = await buildPayload(new Date("2026-11-29T06:00:00Z"), fakeFetcher(), rules, null);
    expect(p.races[0].tvSakerhet).toBe("trolig");
  });

  const previous: RacesPayload = {
    uppdaterad: "2026-11-29T05:00:00.000Z",
    races: [
      { id: "fis-1", sport: "langd", serie: "Världscupen", ort: "Ruka", land: "FIN", gren: "x", klass: "Damer",
        start: "2026-11-29T10:00:00.000Z", startTidKand: true, svenskar: [], startlistaKlar: false, tv: null, tvSakerhet: null, kalla: "" },
      { id: "fis-0", sport: "langd", serie: "Världscupen", ort: "Ruka", land: "FIN", gren: "x", klass: "Damer",
        start: "2026-11-27T10:00:00.000Z", startTidKand: true, svenskar: [], startlistaKlar: false, tv: null, tvSakerhet: null, kalla: "" },
    ],
    fel: {},
  };

  it("keeps previous data when a fetch throws", async () => {
    const f = (async () => { throw new Error("HTTP 502"); }) as Fetcher;
    const p = await buildPayload(new Date("2026-11-29T06:00:00Z"), f, noRules, previous);
    expect(p.races.map((r) => r.id)).toEqual(["fis-1"]);
    expect(p.uppdaterad).toBe(previous.uppdaterad);
    expect(p.fel.fis).toContain("502");
  });

  it("keeps previous data when calendar parses to zero events", async () => {
    const big = "<html>" + "x".repeat(20000) + "</html>";
    const p = await buildPayload(new Date("2026-11-29T06:00:00Z"), fakeFetcher({ [calendarUrl(2027, "WC")]: big }), noRules, previous);
    expect(p.races.filter((r) => r.sport === "langd").map((r) => r.id)).toEqual(["fis-1"]);
    expect(p.fel.fis).toBeTruthy();
  });

  it("no previous and failure gives empty list with error", async () => {
    const f = (async () => { throw new Error("boom"); }) as Fetcher;
    const p = await buildPayload(new Date("2026-11-29T06:00:00Z"), f, noRules, null);
    expect(p).toEqual({ uppdaterad: null, races: [], stallning: [], fel: { fis: expect.stringContaining("boom"), ibu: expect.stringContaining("boom") } });
  });

  it("keeps previous data when an event page parses to zero races", async () => {
    const changed = "<html><body>" + "<div class='new-markup'>x</div>".repeat(500) + "</body></html>";
    const p = await buildPayload(new Date("2026-11-29T06:00:00Z"),
      fakeFetcher({ [eventUrl("63002", 2027)]: changed }), noRules, previous);
    expect(p.races.filter((r) => r.sport === "langd").map((r) => r.id)).toEqual(["fis-1"]);
    expect(p.fel.fis).toBeTruthy();
  });

  it("fetches sequentially", async () => {
    let active = 0, max = 0;
    const inner = fakeFetcher();
    const f = (async (u: string) => { active++; max = Math.max(max, active); await new Promise((r) => setTimeout(r, 1)); const res = await inner(u); active--; return res; }) as Fetcher;
    await buildPayload(new Date("2026-11-29T06:00:00Z"), f, noRules, null);
    expect(max).toBe(1);
  });
});

describe("buildPayload with IBU", () => {
  const prevIbu: RacesPayload = {
    uppdaterad: "2026-12-03T05:00:00.000Z",
    races: [
      { id: "ibu-old", sport: "skidskytte", serie: "Världscupen", ort: "Hochfilzen", land: "AUT", gren: "x", klass: "Damer",
        start: "2026-12-04T10:25:00.000Z", startTidKand: true, svenskar: [], startlistaKlar: false, tv: null, tvSakerhet: null, kalla: "" },
      { id: "fis-old", sport: "langd", serie: "Världscupen", ort: "Trondheim", land: "NOR", gren: "x", klass: "Damer",
        start: "2026-12-05T10:00:00.000Z", startTidKand: true, svenskar: [], startlistaKlar: false, tv: null, tvSakerhet: null, kalla: "" },
    ],
    fel: {},
  };

  it("includes biathlon races in the window", async () => {
    const p = await buildPayload(new Date("2026-12-03T12:00:00Z"), fakeFetcher(), noRules, null);
    expect(p.races.find((r) => r.id === "ibu-BT2627SWRLCP02SMRL")).toMatchObject({
      sport: "skidskytte", ort: "Hochfilzen", gren: "4x7,5 km stafett", start: "2026-12-06T13:15:00.000Z",
    });
    expect(p.fel).toEqual({});
  });

  it("attaches Swedes to biathlon races within 48h", async () => {
    const f = fakeFetcher({ [resultsUrl("BT2627SWRLCP02SWSP")]: fx("ibu-results-cp01swsp.json") });
    const p = await buildPayload(new Date("2026-12-03T12:00:00Z"), f, noRules, null);
    const r = p.races.find((x) => x.id === "ibu-BT2627SWRLCP02SWSP")!;
    expect(r.startlistaKlar).toBe(true);
    expect(r.svenskar[0]).toEqual({ namn: "Elvira Öberg", startnr: 42 });
    expect(f.calls).not.toContain(resultsUrl("BT2627SWRLCP02SMRL")); // > 48 h bort
  });

  it("IBU failure keeps previous biathlon races while FIS updates", async () => {
    const f = fakeFetcher({ [eventsUrl("2627")]: '{"Message":"Authorization has been denied for this request."}' });
    const p = await buildPayload(new Date("2026-12-03T12:00:00Z"), f, noRules, prevIbu);
    expect(p.races.map((r) => r.id)).toContain("ibu-old");
    expect(p.races.map((r) => r.id)).not.toContain("fis-old"); // FIS lyckades, gammal längd ersätts
    expect(p.fel.ibu).toBeTruthy();
    expect(p.fel.fis).toBeUndefined();
    expect(p.uppdaterad).toBe("2026-12-03T12:00:00.000Z");
  });

  it("FIS failure keeps previous cross-country races while IBU updates", async () => {
    const f = fakeFetcher({ [calendarUrl(2027, "WC")]: "<html>" + "x".repeat(20000) + "</html>" });
    const p = await buildPayload(new Date("2026-12-03T12:00:00Z"), f, noRules, prevIbu);
    expect(p.races.map((r) => r.id)).toContain("fis-old");
    expect(p.races.map((r) => r.id)).not.toContain("ibu-old");
    expect(p.races.some((r) => r.id === "ibu-BT2627SWRLCP02SWSP")).toBe(true);
    expect(p.fel.fis).toBeTruthy();
  });
});

describe("isErrorPage", () => {
  it("detects FIS error page", () => {
    expect(isErrorPage(fx("fis-error-page.html"))).toBe(true);
    expect(isErrorPage(fx("fis-event-63002.html"))).toBe(false);
  });
});

describe("svGren", () => {
  it.each([
    ["20km Mass Start Free", "20 km masstart fri stil"],
    ["10km Interval Start Classic", "10 km intervallstart klassiskt"],
    ["1.2km Sprint Qualification Classic", "1,2 km sprint kval klassiskt"],
    ["1.2km Sprint Final Classic", "1,2 km sprint final klassiskt"],
    ["20km Skiathlon C/F", "20 km skiathlon"],
    ["4x7.5km Relay C/F", "4x7,5 km stafett"],
    ["Team Sprint Free", "lagsprint fri stil"],
    ["Something Unknown", "Something Unknown"],
  ])("%s → %s", (en, sv) => expect(svGren(en)).toBe(sv));
});
