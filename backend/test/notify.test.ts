import { describe, it, expect, vi } from "vitest";
import type { Race } from "../src/model.js";
import type { LiveResult } from "../src/live.js";
import { plan, pruneSent, resultMessage, runNotify, soonMessage, type Sent } from "../src/notify.js";

const NOW = Date.parse("2026-12-12T11:00:00Z");
const min = 60_000;

const race = (over: Partial<Race> = {}): Race => ({
  id: "ibu-A", sport: "skidskytte", serie: "Världscupen", ort: "Le Grand Bornand", land: "FRA",
  gren: "10 km jaktstart", klass: "Damer", start: new Date(NOW + 30 * min).toISOString(), startTidKand: true,
  svenskar: [{ namn: "Elvira Öberg", startnr: 1 }], startlistaKlar: true,
  tv: [{ kanal: "SVT1", stream: "SVT Play" }], tvSakerhet: "bekraftad", kalla: "x", ...over,
});

const result: LiveResult = {
  status: "klart", liveUrl: null,
  topp: [
    { plac: 1, namn: "Elvira Öberg", nation: "SWE", tid: "30:01.2", efter: null, skytte: "0+1+0+0" },
    { plac: 2, namn: "Lou Jeanmonnot", nation: "FRA", tid: "30:05.0", efter: "+3.8", skytte: "1+0+0+0" },
    { plac: 3, namn: "Franziska Preuss", nation: "GER", tid: "30:10.0", efter: "+8.8", skytte: "0+0+1+0" },
  ],
  svenskar: [
    { plac: 1, namn: "Elvira Öberg", nation: "SWE", tid: "30:01.2", efter: null, skytte: "0+1+0+0" },
    { plac: 9, namn: "Ella Halvarsson", nation: "SWE", tid: "31:00.0", efter: "+58.8", skytte: "1+1+0+0" },
  ],
};

describe("plan", () => {
  it("soon: starts within 45 min, once", () => {
    expect(plan([race()], {}, NOW).snart).toHaveLength(1);
    expect(plan([race()], { "ibu-A": ["snart"] }, NOW).snart).toHaveLength(0);
    expect(plan([race({ start: new Date(NOW + 50 * min).toISOString() })], {}, NOW).snart).toHaveLength(0);
    expect(plan([race({ startTidKand: false })], {}, NOW).snart).toHaveLength(0);
  });

  it("no soon notice once started; started races are checked for results until 8 h", () => {
    const started = race({ start: new Date(NOW - 10 * min).toISOString() });
    expect(plan([started], {}, NOW)).toEqual({ snart: [], kollaResultat: [started] });
    expect(plan([started], { "ibu-A": ["klart"] }, NOW).kollaResultat).toHaveLength(0);
    const old = race({ start: new Date(NOW - 9 * 60 * min).toISOString() });
    expect(plan([old], {}, NOW).kollaResultat).toHaveLength(0);
  });

  it("only races with Swedes or an unpublished start list", () => {
    expect(plan([race({ svenskar: [] })], {}, NOW).snart).toHaveLength(0);
    expect(plan([race({ svenskar: [], startlistaKlar: false })], {}, NOW).snart).toHaveLength(1);
  });
});

describe("messages", () => {
  it("soon message has no exact time", () => {
    const m = soonMessage(race());
    expect(m.title).toBe("Snart börjar 10 km jaktstart, damer");
    expect(m.body).toBe("Le Grand Bornand · SVT1\n🇸🇪 Elvira Öberg");
    expect(m.body).not.toMatch(/\d\d:\d\d/);
  });

  it("result message: top 3 then remaining Swedes", () => {
    const m = resultMessage(race(), result);
    expect(m.title).toBe("Resultat: 10 km jaktstart, damer");
    expect(m.body.split("\n")).toEqual([
      "1. 🇸🇪 Elvira Öberg 30:01.2 (0+1+0+0)",
      "2. Lou Jeanmonnot +3.8 (1+0+0+0)",
      "3. Franziska Preuss +8.8 (0+0+1+0)",
      "9. 🇸🇪 Ella Halvarsson +58.8 (1+1+0+0)",
    ]);
  });
});

describe("runNotify", () => {
  const deps = (races: Race[], sent: Sent, live: LiveResult = result) => ({
    races: async () => races,
    live: vi.fn(async () => live),
    readSent: vi.fn(async () => structuredClone(sent)),
    writeSent: vi.fn(async () => {}),
    broadcast: vi.fn(async () => {}),
    now: () => NOW,
  });

  it("nothing due: no fetches, no writes", async () => {
    const d = deps([race({ start: new Date(NOW + 5 * 60 * min).toISOString() })], {});
    expect(await runNotify(d)).toEqual({ skickade: [] });
    expect(d.writeSent).not.toHaveBeenCalled();
    expect(d.broadcast).not.toHaveBeenCalled();
    expect(d.readSent).not.toHaveBeenCalled(); // sparar Blob-läsningar
  });

  it("sends soon, remembers it", async () => {
    const d = deps([race()], {});
    await runNotify(d);
    expect(d.broadcast).toHaveBeenCalledTimes(1);
    expect(d.writeSent).toHaveBeenCalledWith({ "ibu-A": ["snart"] });
  });

  it("result sent only when final; live race is retried next run", async () => {
    const started = race({ start: new Date(NOW - 40 * min).toISOString() });
    const live = deps([started], { "ibu-A": ["snart"] }, { ...result, status: "live" });
    await runNotify(live);
    expect(live.broadcast).not.toHaveBeenCalled();
    expect(live.writeSent).not.toHaveBeenCalled();

    const done = deps([started], { "ibu-A": ["snart"] });
    await runNotify(done);
    expect(done.broadcast).toHaveBeenCalledWith(expect.objectContaining({ tag: "ibu-A-klart" }));
    expect(done.writeSent).toHaveBeenCalledWith({ "ibu-A": ["snart", "klart"] });
  });

  it("final without Swedes: marked done but not sent", async () => {
    const started = race({ start: new Date(NOW - 40 * min).toISOString() });
    const d = deps([started], {}, { ...result, svenskar: [] });
    await runNotify(d);
    expect(d.broadcast).not.toHaveBeenCalled();
    expect(d.writeSent).toHaveBeenCalledWith({ "ibu-A": ["klart"] });
  });

  it("live source error is skipped, not marked", async () => {
    const started = race({ start: new Date(NOW - 40 * min).toISOString() });
    const d = deps([started], {});
    d.live.mockRejectedValueOnce(new Error("down"));
    await runNotify(d);
    expect(d.writeSent).not.toHaveBeenCalled();
  });
});

describe("pruneSent", () => {
  it("drops races no longer listed", () => {
    expect(pruneSent({ a: ["snart"], b: ["klart"] }, [race({ id: "b" })])).toEqual({ b: ["klart"] });
  });
});
