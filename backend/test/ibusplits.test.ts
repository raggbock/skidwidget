import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { parseIbuSplits, ibuSnapshotLive } from "../src/ibu/splits.js";
import { handleLive } from "../src/handlers.js";
import type { Race, RacesPayload } from "../src/model.js";

/** Inspelad ur IBU:s live-websocket under damernas masstart i Le Grand-Bornand 13/12 2026. */
const snapshot = readFileSync(new URL("./fixtures/ibu-live-mass-start-snapshot.json", import.meta.url), "utf8");

describe("parseIbuSplits", () => {
  it("top 3 at the latest point, Swedes with shooting so far", () => {
    const m = parseIbuSplits(snapshot)!;
    expect(m.punkt).toBe("3,5 km");
    expect(m.topp).toEqual([
      { plac: 1, namn: "Lisa Vittozzi", nation: "ITA", tid: "9:23.7", punkt: "3,5 km", skytte: "0" },
      { plac: 2, namn: "Justine Braisaz-Bouchet", nation: "FRA", tid: "+0.9", punkt: "3,5 km", skytte: "0" },
      { plac: 3, namn: "Lou Jeanmonnot", nation: "FRA", tid: "+1.6", punkt: "3,5 km", skytte: "0" },
    ]);
    expect(m.svenskar).toEqual([
      { plac: 17, namn: "Sara Andersson", nation: "SWE", tid: "+8.6", punkt: "3,5 km", skytte: "0" },
      { plac: 21, namn: "Elvira Öberg", nation: "SWE", tid: "+21.1", punkt: "3,5 km", skytte: "1" },
    ]);
    expect(ibuSnapshotLive(snapshot)).toBe(true);
  });

  it("range exit is labelled as the shooting; Swedes behind stay at their own latest point", () => {
    const s = JSON.parse(snapshot);
    s.leaderBoard["5"] = s.leaderBoard["5"].filter((e: { b: string }) => e.b !== "1"); // Öberg inte vid 3,5 km än
    const m = parseIbuSplits(JSON.stringify(s))!;
    expect(m.svenskar[1]).toEqual({ plac: 21, namn: "Elvira Öberg", nation: "SWE", tid: "+30.1", punkt: "skjutning 1", skytte: "1" });
  });

  it("nothing passed or garbage gives null", () => {
    const s = JSON.parse(snapshot);
    s.leaderBoard = { S: s.leaderBoard.S };
    expect(parseIbuSplits(JSON.stringify(s))).toBeNull();
    expect(parseIbuSplits("trasig")).toBeNull();
    expect(ibuSnapshotLive("trasig")).toBe(false);
  });
});

describe("handleLive biathlon with live splits", () => {
  const race: Race = {
    id: "ibu-BT2627SWRLCP03SWMS", sport: "skidskytte", serie: "Världscupen", ort: "Le Grand-Bornand", land: "FRA",
    gren: "Masstart", klass: "Damer", start: "2026-12-13T11:15:00Z", startTidKand: true, svenskar: [],
    startlistaKlar: true, tv: null, tvSakerhet: null, kalla: "https://x",
  };
  const payload: RacesPayload = { uppdaterad: "x", races: [race], fel: {} };
  const req = new Request(`https://x/api/live?id=${race.id}`);
  const fetch = vi.fn(async (url: string) => url.includes("Competitions")
    ? JSON.stringify([{ RaceId: "BT2627SWRLCP03SWMS", RSC: "BTHW12.5KMMS----------FNL-000100--" }])
    : JSON.stringify({ IsResult: false, Competition: { IsLive: true }, Results: [] }));

  it("adds mellantid from the IBU live snapshot", async () => {
    const ibuLive = vi.fn(async () => snapshot);
    const res = await (await handleLive(req, { readPayload: async () => payload, fetch, ibuLive, now: () => Date.parse("2026-12-13T11:30:00Z") })).json();
    expect(ibuLive).toHaveBeenCalledWith("BT2627SWRLCP03", "BTHW12.5KMMS----------FNL-000100--");
    expect(res.status).toBe("live");
    expect(res.mellantid.topp[0].namn).toBe("Lisa Vittozzi");
  });

  it("still answers when the websocket fails; not opened before the start", async () => {
    const bad = vi.fn(async () => { throw new Error("timeout"); });
    const res = await (await handleLive(req, { readPayload: async () => payload, fetch, ibuLive: bad, now: () => Date.parse("2026-12-13T11:30:00Z") })).json();
    expect(res.status).toBe("live");
    expect(res.mellantid).toBeUndefined();
    const early = vi.fn(async () => snapshot);
    await handleLive(req, { readPayload: async () => payload, fetch, ibuLive: early, now: () => Date.parse("2026-12-13T11:00:00Z") });
    expect(early).not.toHaveBeenCalled();
  });
});
