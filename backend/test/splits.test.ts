import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { parseFisSplits } from "../src/fis/splits.js";
import { handleLive } from "../src/handlers.js";
import type { Race, RacesPayload } from "../src/model.js";

const fixture = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

/** PHP serialize, så att testerna kan bygga egna lägen mitt i ett lopp. */
function php(v: unknown): string {
  if (v === null || v === undefined) return "N;";
  if (typeof v === "number") return Number.isInteger(v) ? `i:${v};` : `d:${v};`;
  if (typeof v === "string") return `s:${Buffer.byteLength(v)}:"${v}";`;
  const entries = Array.isArray(v) ? v.map((x, i) => [i, x] as const) : Object.entries(v as object);
  return `a:${entries.length}:{${entries.map(([k, x]) => (typeof k === "number" || /^\d+$/.test(k) ? `i:${k};` : php(k)) + php(x)).join("")}}`;
}

const racer = (bib: number, last: string, first: string, nat: string, status = "") =>
  [1000 + bib, bib, last, first, nat, "", "", status];

/** Mitt i ett masstartslopp: punkter 0,8 km, bonus, 1,4 km och mål. */
const midRace = `<lt>${php({
  racedef: [["inter", 1, 0.8], ["bonuspoint", 2, 0.8], ["inter", 3, 1.4], ["finish", 99, 5]],
  racers: {
    1: racer(1, "KLAEBO", "Johannes Hoesflot", "NOR"),
    2: racer(2, "JOHANSSON", "Leo", "SWE"),
    3: racer(3, "BERGLUND", "Gustaf", "SWE"),
    4: racer(4, "ANGER", "Edvin", "SWE", "dnf"),
    5: racer(5, "AMUNDSEN", "Harald Oestberg", "NOR"),
    6: racer(6, "GRAHN", "Anton", "SWE"),
  },
  result: {
    1: [141019, 15, 259828],
    2: [141500, null, 260100],
    3: [150000],
    4: [149000],
    5: [141019, 12, 262000],
  },
})}</lt>`;

describe("parseFisSplits", () => {
  it("mid-race: top 3 at the latest point the leaders passed, Swedes at their own latest point", () => {
    expect(parseFisSplits(midRace)).toEqual({
      punkt: "1,4 km",
      topp: [
        { plac: 1, namn: "Johannes Hoesflot Klaebo", nation: "NOR", tid: "4:19.8", punkt: "1,4 km" },
        { plac: 2, namn: "Leo Johansson", nation: "SWE", tid: "+0.3", punkt: "1,4 km" },
        { plac: 3, namn: "Harald Oestberg Amundsen", nation: "NOR", tid: "+2.2", punkt: "1,4 km" },
      ],
      svenskar: [
        { plac: 2, namn: "Leo Johansson", nation: "SWE", tid: "+0.3", punkt: "1,4 km" },
        { plac: 5, namn: "Gustaf Berglund", nation: "SWE", tid: "+9.0", punkt: "0,8 km" },
        { plac: null, namn: "Anton Grahn", nation: "SWE", tid: null, punkt: null },
        { plac: null, namn: "Edvin Anger", nation: "SWE", tid: "DNF", punkt: null },
      ],
    });
  });

  it("shared time gives shared place; bonus points (small numbers) are not times", () => {
    const m = parseFisSplits(midRace.replace("i:2;a:3:{i:0;i:141500", "i:2;a:3:{i:0;i:141019"))!;
    expect(m.topp[0].plac).toBe(1);
  });

  it("finished race: the finish is the latest point", () => {
    const m = parseFisSplits(fixture("fis-live-mass-start-finished.xml"))!;
    expect(m.punkt).toBe("mål");
    expect(m.topp.map((r) => [r.plac, r.namn, r.tid])).toEqual([
      [1, "Johannes Hoesflot Klaebo", "45:42.7"],
      [2, "Andreas Fjorden Ree", "+0.8"],
      [3, "Martin Loewstroem Nyenget", "+1.3"],
    ]);
  });

  it("heat mass start (Davos, recorded during heat 1): only heat 1 is ranked, later heats not started", () => {
    const m = parseFisSplits(fixture("fis-live-heat-mass-start-heat1.xml"))!;
    expect(m.heat).toBe(1);
    expect(m.punkt).toBe("3,1 km");
    expect(m.topp.map((r) => [r.plac, r.namn, r.tid, r.heat])).toEqual([
      [1, "Giovanni Ticco", "6:52.4", 1],
      [2, "Andreas Fjorden Ree", "+0.5", 1],
      [3, "Davide Graz", "+1.0", 1],
    ]);
    expect(m.svenskar[0]).toMatchObject({ namn: "Anton Grahn", heat: 1, plac: 11, tid: "+5.6", punkt: "3,1 km" });
    expect(m.svenskar.slice(1).every((s) => s.tid === null && s.heat! > 1)).toBe(true);
    expect(m.svenskar.slice(1).map((s) => s.heat)).toEqual([2, 3, 4, 4, 4]);
  });

  it("heat mass start: the latest started heat leads; at the finish all heats are ranked together", () => {
    const start = (bib: number, t: string) => [bib, null, bib, null, t];
    const m = parseFisSplits(`<lt>${php({
      racedef: [["inter", 1, 0.9], ["finish", 99, 5.3]],
      racers: {
        1: racer(1, "A", "Anders", "NOR"), 2: racer(2, "GRAHN", "Anton", "SWE"),
        3: racer(3, "B", "Bo", "FIN"), 4: racer(4, "POROMAA", "William", "SWE"),
        5: racer(5, "C", "Cid", "ITA"),
      },
      startlist: [start(1, "11:00:00"), start(2, "11:00:00"), start(3, "11:16:00"), start(4, "11:16:00"), start(5, "11:32:00")],
      // Heat 1 i mål; heat 2 vid 0,9 km (tider från heatets start); heat 3 inte startat.
      result: { 1: [140000, 700000], 2: [141000, 702000], 3: [150000], 4: [149000] },
    })}</lt>`)!;
    expect(m).toMatchObject({ heat: 2, punkt: "0,9 km" });
    expect(m.topp.map((r) => [r.plac, r.namn, r.tid])).toEqual([[1, "William Poromå", "2:29.0"], [2, "Bo B", "+1.0"]]);
    expect(m.svenskar).toEqual([
      { plac: 1, namn: "William Poromå", nation: "SWE", tid: "2:29.0", punkt: "0,9 km", heat: 2 },
      { plac: 2, namn: "Anton Grahn", nation: "SWE", tid: "+2.0", punkt: "mål", heat: 1 },
    ]);
    // Heat 2 i mål snabbare än heat 1: Poromaa leder totalt, Grahn blir 3:a.
    const done = parseFisSplits(`<lt>${php({
      racedef: [["inter", 1, 0.9], ["finish", 99, 5.3]],
      racers: { 1: racer(1, "A", "Anders", "NOR"), 2: racer(2, "GRAHN", "Anton", "SWE"), 3: racer(3, "B", "Bo", "FIN"), 4: racer(4, "POROMAA", "William", "SWE") },
      startlist: [start(1, "11:00:00"), start(2, "11:00:00"), start(3, "11:16:00"), start(4, "11:16:00")],
      result: { 1: [140000, 700000], 2: [141000, 702000], 3: [150000, 701000], 4: [149000, 690000] },
    })}</lt>`)!;
    expect(done.topp.map((r) => [r.plac, r.namn, r.tid])).toEqual([[1, "William Poromå", "11:30.0"], [3, "Bo B", "+11.0"]]);
    expect(done.svenskar.map((r) => [r.namn, r.plac, r.tid, r.heat])).toEqual([
      ["William Poromå", 1, "11:30.0", 2], ["Anton Grahn", 4, "+12.0", 1],
    ]);
  });

  it("nothing passed yet, or garbage, gives null", () => {
    expect(parseFisSplits(`<lt>${php({ racedef: [["inter", 1, 0.8]], racers: { 1: racer(1, "A", "B", "SWE") }, result: {} })}</lt>`)).toBeNull();
    expect(parseFisSplits("<html>404</html>")).toBeNull();
    expect(parseFisSplits("<lt>a:3:{trasig")).toBeNull();
  });
});

describe("handleLive for a distance race", () => {
  const race: Race = {
    id: "fis-52101", sport: "langd", serie: "Världscupen", ort: "Davos", land: "SUI",
    gren: "10 km masstart fri stil", klass: "Herrar", start: "2026-12-13T10:00:00.000Z", startTidKand: true,
    svenskar: [], startlistaKlar: true, tv: null, tvSakerhet: null, kalla: "https://www.fis-ski.com/race52101",
  };
  const payload: RacesPayload = { uppdaterad: "x", fel: {}, races: [race] };
  const req = new Request("https://x/api/live?id=fis-52101");
  const page = '<a href="https://live.fis-ski.com/cc-0015/results-pda.htm">Live</a>';
  const now = () => Date.parse("2026-12-13T10:10:00Z");

  it("adds the latest intermediate from FIS live timing", async () => {
    const fetch = vi.fn(async (url: string) => (url.endsWith("main.xml") ? midRace : page));
    const body = await (await handleLive(req, { readPayload: async () => payload, fetch, now })).json();
    expect(fetch).toHaveBeenCalledWith("https://live.fis-ski.com/cc-0015/main.xml");
    expect(body.status).toBe("live");
    expect(body.mellantid.punkt).toBe("1,4 km");
  });

  it("live timing down: still shows the plain live state", async () => {
    const fetch = vi.fn(async (url: string) => { if (url.endsWith("main.xml")) throw new Error("503"); return page; });
    const body = await (await handleLive(req, { readPayload: async () => payload, fetch, now })).json();
    expect(body.status).toBe("live");
    expect(body.mellantid).toBeUndefined();
  });

  it("not started: live timing is not fetched", async () => {
    const fetch = vi.fn(async () => page);
    await handleLive(req, { readPayload: async () => payload, fetch, now: () => Date.parse("2026-12-13T09:00:00Z") });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
