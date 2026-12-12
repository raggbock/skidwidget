import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { formatName, parseStartList } from "../src/fis/startlist.js";
import { parseSprintLive, sprintDataUrl, unserializePhp } from "../src/fis/sprintlive.js";
import { estimateHeatTimes } from "../src/build.js";
import { withHeat } from "../src/notify.js";
import { handleLive } from "../src/handlers.js";
import type { Race, RacesPayload } from "../src/model.js";

const fixture = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

describe("sprint final start list (after qualification)", () => {
  const sl = parseStartList(fixture("fis-race-52104-sprint-heats.html"));

  it("gives each Swede her quarterfinal heat", () => {
    expect(sl.heats).toBe(5);
    expect(sl.svenskar).toEqual([
      { namn: "Jonna Sundling", startnr: 1, heat: 1 },
      { namn: "Linn Svahn", startnr: 3, heat: 2 },
      { namn: "Emma Ribom", startnr: 8, heat: 3 },
      { namn: "Maja Dahlqvist", startnr: 27, heat: 3 },
      { namn: "Johanna Hagström", startnr: 21, heat: 4 },
    ]);
  });

  it("result page (grouped by elimination round) has no heats and no duplicates", () => {
    const res = parseStartList(fixture("fis-race-52104-final-result.html"));
    expect(res.heats).toBe(0);
    expect(res.svenskar.every((a) => a.heat === undefined)).toBe(true);
    const namn = res.svenskar.map((a) => a.namn);
    expect(new Set(namn).size).toBe(namn.length);
    expect(namn).toContain("Linn Svahn");
  });
});

describe("formatName", () => {
  it("only turns OE/AE/AA into ö/ä/å for Swedes", () => {
    expect(formatName("HAGSTROEM Johanna")).toBe("Johanna Hagström");
    expect(formatName("KLAEBO Johannes Hoesflot", false)).toBe("Johannes Hoesflot Klaebo");
  });
});

describe("estimateHeatTimes", () => {
  const race = (id: string, klass: Race["klass"], start: string, heats: number[]): Race => ({
    id, sport: "langd", serie: "Världscupen", ort: "Davos", land: "SUI", gren: "1,2 km sprint final fri stil",
    klass, start, startTidKand: true, startlistaKlar: true, tv: null, tvSakerhet: null, kalla: "",
    svenskar: heats.map((h, i) => ({ namn: `A${i}`, startnr: i + 1, heat: h })),
  });

  it("spreads the gap to the other gender's start over the first gender's heats", () => {
    const d = race("d", "Damer", "2026-12-12T16:00:00.000Z", [1, 3]);
    const h = race("h", "Herrar", "2026-12-12T16:25:00.000Z", [2]);
    estimateHeatTimes([d, h], new Map([["d", 5], ["h", 5]]));
    expect(d.svenskar.map((a) => a.heatTid)).toEqual(["2026-12-12T16:00:00.000Z", "2026-12-12T16:10:00.000Z"]);
    expect(h.svenskar[0].heatTid).toBe("2026-12-12T16:30:00.000Z");
  });

  it("uses ~4 minutes without a partner race and skips races without heats", () => {
    const d = race("d", "Damer", "2026-12-12T16:00:00.000Z", [2]);
    const x = race("x", "Herrar", "2026-12-12T18:00:00.000Z", []);
    estimateHeatTimes([d, x], new Map([["d", 5]]));
    expect(d.svenskar[0].heatTid).toBe("2026-12-12T16:04:00.000Z");
  });
});

describe("withHeat", () => {
  it("adds heat and Swedish local time", () => {
    expect(withHeat({ namn: "Linn Svahn", startnr: 3, heat: 2, heatTid: "2026-12-12T16:05:00.000Z" }))
      .toBe("Linn Svahn (heat 2 ca 17:05)");
    expect(withHeat({ namn: "Ebba Andersson", startnr: 40 })).toBe("Ebba Andersson");
  });
});

describe("parseSprintLive", () => {
  const damer = parseSprintLive(fixture("fis-live-sprint-final-damer.xml"));

  it("reads every round and heat, sorted by time", () => {
    expect(damer.map((o) => o.namn)).toEqual(["Kvartsfinal", "Semifinal", "Final"]);
    expect(damer[0].heat).toHaveLength(5);
    const final = damer[2].heat[0].akare;
    expect(final[0]).toEqual({ plac: 1, namn: "Linn Svahn", nation: "SWE", tid: "2:43.6", vidare: null });
    expect(final[1]).toMatchObject({ plac: 2, namn: "Gina Del Rio", tid: "+1.5" });
    expect(damer[2].pagar).toBe(false);
  });

  it("marks who went on, including lucky losers", () => {
    const qf4 = damer[0].heat[3].akare;
    expect(qf4.find((a) => a.namn === "Johanna Hagström")).toMatchObject({ plac: 4, vidare: true });
    expect(qf4.find((a) => a.namn === "Federica Cassol")?.vidare).toBe(false);
  });

  it("a round without times is in progress; foreign names keep their spelling", () => {
    const herrar = parseSprintLive(fixture("fis-live-sprint-final-herrar.xml"));
    expect(herrar[2]).toMatchObject({ namn: "Final", pagar: true });
    expect(herrar[2].heat[0].akare.every((a) => a.plac === null && a.tid === null)).toBe(true);
    expect(herrar[0].heat[0].akare[0].namn).toBe("Johannes Hoesflot Klaebo");
  });

  it("garbage gives no rounds", () => {
    expect(parseSprintLive("<html>404</html>")).toEqual([]);
    expect(parseSprintLive("<lt>a:1:{s:3:")).toEqual([]);
  });

  it("unserializePhp counts string length in UTF-8 bytes", () => {
    expect(unserializePhp('a:2:{i:0;s:6:"Hö ö";i:1;d:-3.5;}')).toEqual({ 0: "Hö ö", 1: -3.5 });
  });

  it("only fetches data from live.fis-ski.com", () => {
    expect(sprintDataUrl("https://live.fis-ski.com/cc-0018/results-pda.htm")).toBe("https://live.fis-ski.com/cc-0018/main.xml");
    expect(sprintDataUrl("https://evil.example/cc-0018/results-pda.htm")).toBeNull();
  });
});

describe("handleLive for a sprint final", () => {
  const race: Race = {
    id: "fis-52104", sport: "langd", serie: "Världscupen", ort: "Davos", land: "SUI",
    gren: "1,2 km sprint final fri stil", klass: "Damer", start: "2026-12-12T16:00:00.000Z", startTidKand: true,
    svenskar: [], startlistaKlar: true, tv: null, tvSakerhet: null, kalla: "https://www.fis-ski.com/race52104",
  };
  const payload: RacesPayload = { uppdaterad: "x", fel: {}, races: [race] };
  const req = new Request("https://x/api/live?id=fis-52104");
  const page = '<a href="https://live.fis-ski.com/cc-0018/results-pda.htm">Live</a>';

  it("adds all heats from FIS live timing", async () => {
    const fetch = vi.fn(async (url: string) =>
      url.endsWith("main.xml") ? fixture("fis-live-sprint-final-damer.xml") : page);
    const res = await handleLive(req, { readPayload: async () => payload, fetch, now: () => Date.parse("2026-12-12T16:30:00Z") });
    const body = await res.json();
    expect(fetch).toHaveBeenCalledWith("https://live.fis-ski.com/cc-0018/main.xml");
    expect(body.status).toBe("live");
    expect(body.omgangar).toHaveLength(3);
  });

  it("does not touch live timing before the start, and survives it failing", async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith("main.xml")) throw new Error("gone");
      return page;
    });
    const before = await handleLive(req, { readPayload: async () => payload, fetch, now: () => Date.parse("2026-12-12T15:00:00Z") });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await before.json()).omgangar).toBeUndefined();
    const after = await handleLive(req, { readPayload: async () => payload, fetch, now: () => Date.parse("2026-12-12T16:30:00Z") });
    expect(after.status).toBe(200);
    expect((await after.json()).status).toBe("live");
  });
});

describe("parseFisLive on a sprint final result page", () => {
  it("uses ranks even though there are no times", async () => {
    const { parseFisLive } = await import("../src/live.js");
    const res = parseFisLive(fixture("fis-race-52104-final-result.html"), true);
    expect(res.status).toBe("klart");
    expect(res.topp.map((r) => r.namn)).toEqual(["Linn Svahn", "Gina Del Rio", "Sonjaa Schmidt"]);
    expect(res.svenskar.find((r) => r.namn === "Jonna Sundling")?.plac).toBe(5);
  });

  it("the start list before the final is not a result", async () => {
    const { parseFisLive } = await import("../src/live.js");
    expect(parseFisLive(fixture("fis-race-52104-sprint-heats.html"), true).status).toBe("live");
  });
});
