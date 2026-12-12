import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseFisLive, parseIbuLive } from "../src/live.js";

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

describe("parseIbuLive", () => {
  it("final sprint: top 3 and Swedes with shooting and gap", () => {
    const r = parseIbuLive(fx("ibu-results-cp01swsp.json"));
    expect(r.status).toBe("klart");
    expect(r.topp.map((x) => x.namn)).toEqual(["Elvira Öberg", "Justine Braisaz-Bouchet", "Kamila Zuk"]);
    expect(r.topp[0]).toMatchObject({ plac: 1, tid: "21:05.6", efter: null, skytte: "0+1" });
    expect(r.svenskar).toContainEqual(
      { plac: 6, namn: "Ella Halvarsson", nation: "SWE", tid: "21:21.7", efter: "+16.1", skytte: "0+1" });
  });

  it("relay: only team rows, not legs", () => {
    const r = parseIbuLive(fx("ibu-results-cp01mxrl.json"));
    expect(r.topp.map((x) => x.namn)).toEqual(["Norway", "France", expect.any(String)]);
    expect(r.svenskar.every((x) => x.namn === "Sweden")).toBe(true);
  });

  it("live flag gives status live", () => {
    const j = JSON.parse(fx("ibu-results-cp01swsp.json"));
    j.Competition.IsLive = true;
    j.IsResult = false;
    expect(parseIbuLive(JSON.stringify(j)).status).toBe("live");
  });

  it("start list only / garbage gives vantar", () => {
    expect(parseIbuLive(JSON.stringify({ IsStartList: true, IsResult: false, Competition: {}, Results: [] })).status)
      .toBe("vantar");
    expect(parseIbuLive("not json").status).toBe("vantar");
  });
});

describe("parseFisLive", () => {
  it("finished race: top 3 and Swedes, gaps computed", () => {
    const r = parseFisLive(fx("fis-race-52084-result.html"), true);
    expect(r.status).toBe("klart");
    expect(r.topp[0]).toMatchObject({ plac: 1, namn: "Ebba Andersson", nation: "SWE", tid: "25:19.4", efter: null });
    expect(r.topp[1]).toMatchObject({ plac: 2, namn: "Linn Svahn", efter: "+9.1" });
    expect(r.topp).toHaveLength(3);
    expect(r.svenskar.length).toBeGreaterThanOrEqual(2);
  });

  it("start list only: live link once started, otherwise waiting", () => {
    const html = fx("fis-race-52106-teamsprint.html");
    expect(parseFisLive(html, false)).toMatchObject({ status: "vantar", topp: [] });
    expect(parseFisLive(html, true)).toMatchObject({
      status: "live", liveUrl: "https://live.fis-ski.com/cc-0020/results-pda.htm",
    });
  });
});
