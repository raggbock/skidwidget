import { describe, it, expect, vi } from "vitest";
import { handleFresh, handleLive, handleRaces, handleRefresh, resetFresh, toWrite, MAX_CHANGE_WRITES, type Deps } from "../src/handlers.js";
import type { RacesPayload } from "../src/model.js";

const stored: RacesPayload = { uppdaterad: "2026-11-29T05:00:00.000Z", races: [], fel: {} };
const fresh: RacesPayload = { uppdaterad: "2026-11-29T06:00:00.000Z", races: [], fel: {} };

function deps(over: Partial<Deps> = {}): Deps {
  return {
    token: "hemlig",
    readPayload: vi.fn(async () => stored),
    writePayload: vi.fn(async () => {}),
    build: vi.fn(async () => fresh),
    now: () => Date.parse("2026-11-29T06:00:30.000Z"),
    ...over,
  };
}

const post = (auth?: string) =>
  new Request("https://x/api/refresh", { method: "POST", headers: auth ? { Authorization: auth } : {} });

describe("handleRefresh", () => {
  it("rejects missing token", async () => {
    const d = deps();
    expect((await handleRefresh(post(), d)).status).toBe(401);
    expect(d.build).not.toHaveBeenCalled();
  });

  it("rejects wrong token", async () => {
    expect((await handleRefresh(post("Bearer fel"), deps())).status).toBe(401);
  });

  it("rejects when server token is unset", async () => {
    expect((await handleRefresh(post("Bearer "), deps({ token: "" }))).status).toBe(401);
  });

  it("builds from previous and writes", async () => {
    const d = deps();
    const res = await handleRefresh(post("Bearer hemlig"), d);
    expect(res.status).toBe(200);
    expect(d.build).toHaveBeenCalledWith(stored);
    expect(d.writePayload).toHaveBeenCalledWith({ ...fresh, skriv: { dag: "2026-11-29", antal: 0 } });
    expect(await res.json()).toEqual({ antal: 0, fel: {}, skrev: true });
  });

  it("runs the after hook with the new data, and its errors do not fail the refresh", async () => {
    const after = vi.fn(async () => { throw new Error("push nere"); });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await handleRefresh(post("Bearer hemlig"), deps({ after }));
    expect(res.status).toBe(200);
    expect(after).toHaveBeenCalledWith(fresh);
    err.mockRestore();
  });

  it("does not run the after hook when unauthorized", async () => {
    const after = vi.fn();
    await handleRefresh(post("Bearer fel"), deps({ after }));
    expect(after).not.toHaveBeenCalled();
  });
});

describe("toWrite (Blob quota)", () => {
  const T = Date.parse("2026-12-12T18:00:00.000Z");
  const p = (min: number, extra: Partial<RacesPayload> = {}): RacesPayload =>
    ({ uppdaterad: new Date(T - min * 60_000).toISOString(), races: [], fel: {}, ...extra });
  const next = p(0);

  it("skips unchanged data written recently", () => {
    expect(toWrite(next, { ...p(10), skriv: { dag: "2026-12-12", antal: 3 } }, T)).toBeNull();
  });
  it("writes unchanged data once an hour so 'Uppdaterad' stays current", () => {
    expect(toWrite(next, p(56), T)).toEqual({ ...next, skriv: { dag: "2026-12-12", antal: 0 } });
  });
  it("writes changed data and counts it", () => {
    const prev = { ...p(5, { fel: { ibu: "x" } }), skriv: { dag: "2026-12-12", antal: 3 } };
    expect(toWrite(next, prev, T)?.skriv).toEqual({ dag: "2026-12-12", antal: 4 });
  });
  it("stops change writes at the daily cap but keeps the hourly write", () => {
    const prev = (min: number) => ({ ...p(min, { fel: { ibu: "x" } }), skriv: { dag: "2026-12-12", antal: MAX_CHANGE_WRITES } });
    expect(toWrite(next, prev(5), T)).toBeNull();
    expect(toWrite(next, prev(60), T)?.skriv).toEqual({ dag: "2026-12-12", antal: MAX_CHANGE_WRITES });
  });
  it("resets the counter on a new day", () => {
    const prev = { ...p(5, { fel: { ibu: "x" } }), skriv: { dag: "2026-12-11", antal: MAX_CHANGE_WRITES } };
    expect(toWrite(next, prev, T)?.skriv).toEqual({ dag: "2026-12-12", antal: 1 });
  });
  it("never writes a payload that has never been updated", () => {
    expect(toWrite({ uppdaterad: null, races: [], fel: {} }, null, T)).toBeNull();
  });
  it("writes the first payload", () => {
    expect(toWrite(next, null, T)).not.toBeNull();
  });
});

describe("handleFresh", () => {
  const get = (q = "") => new Request(`https://x/api/fresh${q}`);

  it("rejects query strings so the CDN cache cannot be bypassed", async () => {
    resetFresh();
    const d = deps();
    expect((await handleFresh(get("?x=1"), d)).status).toBe(400);
    expect(d.build).not.toHaveBeenCalled();
  });

  it("refreshes, returns the new data with a CDN cache header, and reuses it within a minute", async () => {
    resetFresh();
    const d = deps();
    const res = await handleFresh(get(), d);
    expect(res.headers.get("Cache-Control")).toBe("s-maxage=240");
    expect(await res.json()).toEqual(fresh);
    await handleFresh(get(), d);
    expect(d.build).toHaveBeenCalledTimes(1);
  });

  it("falls back to stored data when the build never succeeded", async () => {
    resetFresh();
    const d = deps({ build: vi.fn(async () => ({ uppdaterad: null, races: [], fel: { fis: "x" } })) });
    expect(await (await handleFresh(get(), d)).json()).toEqual(stored);
  });
});

describe("handleRaces", () => {
  it("returns stored payload with cache header", async () => {
    const res = await handleRaces(deps());
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("s-maxage=300, stale-while-revalidate=600");
    expect(await res.json()).toEqual(stored);
  });

  it("returns empty payload when nothing stored", async () => {
    const res = await handleRaces(deps({ readPayload: async () => null }));
    expect(await res.json()).toEqual({ uppdaterad: null, races: [], fel: {} });
  });
});

describe("refresh safety", () => {
  it("returns 502 but still writes when FIS failed with previous data", async () => {
    const d = deps({ build: vi.fn(async () => ({ ...stored, fel: { fis: "HTTP 502" } })) });
    const res = await handleRefresh(post("Bearer hemlig"), d);
    expect(res.status).toBe(502);
    expect(d.writePayload).toHaveBeenCalled();
  });

  it("never writes a payload that has never been updated", async () => {
    const d = deps({ readPayload: async () => null, build: vi.fn(async () => ({ uppdaterad: null, races: [], fel: { fis: "x" } })) });
    const res = await handleRefresh(post("Bearer hemlig"), d);
    expect(res.status).toBe(502);
    expect(d.writePayload).not.toHaveBeenCalled();
  });

  it("propagates read errors instead of treating them as empty", async () => {
    const d = deps({ readPayload: async () => { throw new Error("blob 500"); } });
    await expect(handleRefresh(post("Bearer hemlig"), d)).rejects.toThrow("blob 500");
    expect(d.writePayload).not.toHaveBeenCalled();
  });
});

describe("handleLive", () => {
  const race = (over: Partial<RacesPayload["races"][number]>) => ({
    id: "ibu-X", sport: "skidskytte", serie: "", ort: "", land: "", gren: "", klass: "Damer",
    start: "2026-12-11T13:15:00.000Z", startTidKand: true, svenskar: [], startlistaKlar: true,
    tv: null, tvSakerhet: null, kalla: "https://www.fis-ski.com/x", ...over,
  }) as RacesPayload["races"][number];
  const payload: RacesPayload = { uppdaterad: "x", fel: {}, races: [
    race({ id: "ibu-BT1" }), race({ id: "fis-1", sport: "langd", kalla: "https://www.fis-ski.com/race1" }),
  ] };
  const get = (id: string) => new Request(`https://x/api/live?id=${encodeURIComponent(id)}`);

  it("unknown id is 404 and fetches nothing", async () => {
    const fetch = vi.fn();
    const res = await handleLive(get("https://evil.example"), { readPayload: async () => payload, fetch });
    expect(res.status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("biathlon fetches IBU results for the race", async () => {
    const fetch = vi.fn(async () => JSON.stringify({ IsResult: false, Competition: { IsLive: false }, Results: [] }));
    const res = await handleLive(get("ibu-BT1"), { readPayload: async () => payload, fetch });
    expect(res.status).toBe(200);
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("Results?RaceId=BT1"));
    expect((await res.json()).status).toBe("vantar");
  });

  it("biathlon prefers the fresh IBU source", async () => {
    const fetch = vi.fn();
    const fetchFresh = vi.fn(async () => JSON.stringify({ IsResult: true, Competition: { IsLive: false }, Results: [
      { ResultOrder: 1, Rank: "1", IsTeam: false, Leg: null, Name: "SAMUELSSON Sebastian", Nat: "SWE", TotalTime: "22:55.4", Result: null, Behind: "0.0", Shootings: "0+0", IRM: null },
    ] }));
    const res = await handleLive(get("ibu-BT1"), { readPayload: async () => payload, fetch, fetchFresh });
    expect(fetchFresh).toHaveBeenCalledWith(expect.stringContaining("www.biathlonresults.com/modules/sportapi/api/Results?RaceId=BT1"));
    expect(fetch).not.toHaveBeenCalled();
    expect((await res.json()).topp[0].namn).toBe("Sebastian Samuelsson");
  });

  it("biathlon falls back to bw when the fresh source fails", async () => {
    const fetch = vi.fn(async () => JSON.stringify({ IsResult: false, Competition: { IsLive: true }, Results: [] }));
    const fetchFresh = vi.fn(async () => { throw new Error("HTTP 401"); });
    const res = await handleLive(get("ibu-BT1"), { readPayload: async () => payload, fetch, fetchFresh });
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("bw.biathlonresults.com"));
    expect((await res.json()).status).toBe("live");
  });

  it("cross-country fetches the FIS race page; source error gives 502", async () => {
    const fetch = vi.fn(async () => { throw new Error("down"); });
    const res = await handleLive(get("fis-1"), { readPayload: async () => payload, fetch });
    expect(fetch).toHaveBeenCalledWith("https://www.fis-ski.com/race1");
    expect(res.status).toBe(502);
  });
});
