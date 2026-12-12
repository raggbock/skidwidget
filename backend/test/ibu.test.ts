import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  ibuSeasonId, eventsUrl, competitionsUrl, resultsUrl,
  parseEvents, parseCompetitions, competitionToRace, parseIbuStartList, formatIbuName, ibuGren,
} from "../src/ibu/api.js";

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

describe("urls and season", () => {
  it("season id from date", () => {
    expect(ibuSeasonId(new Date("2026-11-29T12:00:00Z"))).toBe("2627");
    expect(ibuSeasonId(new Date("2027-03-01T12:00:00Z"))).toBe("2627");
    expect(ibuSeasonId(new Date("2027-08-01T12:00:00Z"))).toBe("2728");
  });
  it("builds bw host urls", () => {
    expect(eventsUrl("2627")).toBe("https://bw.biathlonresults.com/modules/sportapi/api/Events?SeasonId=2627&Level=1");
    expect(competitionsUrl("BT2627SWRLCP02")).toBe("https://bw.biathlonresults.com/modules/sportapi/api/Competitions?EventId=BT2627SWRLCP02");
    expect(resultsUrl("X")).toBe("https://bw.biathlonresults.com/modules/sportapi/api/Results?RaceId=X");
  });
});

describe("parseEvents", () => {
  it("parses Hochfilzen week", () => {
    expect(parseEvents(fx("ibu-events-2627.json"))).toContainEqual({
      eventId: "BT2627SWRLCP02", ort: "Hochfilzen", land: "AUT",
      fran: "2026-11-30T12:00:00Z", till: "2026-12-06T12:00:00Z", serie: "Världscupen",
    });
  });
  it("rejects non-JSON or non-array (e.g. error page)", () => {
    expect(() => parseEvents("<html>error</html>")).toThrow();
    expect(() => parseEvents('{"Message":"Authorization has been denied"}')).toThrow();
  });
});

describe("competitionToRace", () => {
  const ev = parseEvents(fx("ibu-events-2627.json")).find((e) => e.eventId === "BT2627SWRLCP02")!;
  const comps = parseCompetitions(fx("ibu-competitions-cp02.json"));

  it("maps women's sprint", () => {
    const r = competitionToRace(comps.find((c) => c.RaceId === "BT2627SWRLCP02SWSP")!, ev);
    expect(r).toEqual({
      id: "ibu-BT2627SWRLCP02SWSP", sport: "skidskytte", serie: "Världscupen", ort: "Hochfilzen", land: "AUT",
      gren: "7,5 km sprint", klass: "Damer", start: "2026-12-04T10:25:00.000Z", startTidKand: true,
      svenskar: [], startlistaKlar: false, tv: null, tvSakerhet: null,
      kalla: "https://www.biathlonworld.com/calendar",
    });
  });

  it("maps relay and men's pursuit", () => {
    const relay = competitionToRace(comps.find((c) => c.RaceId === "BT2627SWRLCP02SMRL")!, ev)!;
    expect(relay).toMatchObject({ gren: "4x7,5 km stafett", klass: "Herrar" });
    const pu = competitionToRace(comps.find((c) => c.RaceId === "BT2627SWRLCP02SMPU")!, ev)!;
    expect(pu.gren).toBe("12,5 km jaktstart");
  });

  it("drops cancelled races", () => {
    const c = { ...comps[0], StatusId: 2, StatusText: "Cancelled" };
    expect(competitionToRace(c, ev)).toBeNull();
  });
});

describe("ibuGren", () => {
  it.each([
    ["IN", "15", "15 km distans"], ["MS", "12.5", "12,5 km masstart"],
    ["SR", "6+7.5", "6+7,5 km singelmixed"], ["XX", "5", "5 km"],
  ])("%s %s → %s", (d, km, sv) => expect(ibuGren(d, km)).toBe(sv));
});

describe("parseIbuStartList", () => {
  it("finds Swedes in sprint with bib and Swedish letters", () => {
    const sl = parseIbuStartList(fx("ibu-results-cp01swsp.json"));
    expect(sl.publicerad).toBe(true);
    expect(sl.svenskar[0]).toEqual({ namn: "Elvira Öberg", startnr: 42 });
    expect(sl.svenskar.map((a) => a.namn)).toContain("Anna-Karin Heijdenberg");
    expect(sl.svenskar).toHaveLength(6);
  });

  it("relay lists Swedish team members, not the team row", () => {
    const sl = parseIbuStartList(fx("ibu-results-cp01mxrl.json"));
    expect(sl.svenskar).toEqual([
      { namn: "Elvira Öberg", startnr: 3 }, { namn: "Anna-Karin Heijdenberg", startnr: 3 },
      { namn: "Jesper Nelin", startnr: 3 }, { namn: "Viktor Brandt", startnr: 3 },
    ]);
  });

  it("unpublished start list", () => {
    expect(parseIbuStartList(fx("ibu-results-cp02swsp.json"))).toEqual({ publicerad: false, svenskar: [] });
  });
});

describe("formatIbuName", () => {
  it.each([
    ["OEBERG Elvira", "Elvira Öberg"],
    ["HALVARSSON Ella", "Ella Halvarsson"],
    ["SAMUELSSON Sebastian", "Sebastian Samuelsson"],
    ["PONSILUOMA Martin", "Martin Ponsiluoma"],
  ])("%s → %s", (raw, out) => expect(formatIbuName(raw)).toBe(out));
});
