import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { formatName, parseStartList, raceUrl } from "../src/fis/startlist.js";

const fixture = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

describe("parseStartList", () => {
  const sl = parseStartList(fixture("fis-race-52084.html"));

  it("finds Ebba Andersson with bib", () => {
    expect(sl.publicerad).toBe(true);
    expect(sl.svenskar).toContainEqual({ namn: "Ebba Andersson", startnr: 40 });
  });

  it("only includes SWE athletes", () => {
    expect(sl.svenskar.map((a) => a.namn)).toEqual([
      "Ebba Andersson", "Linn Svahn", "Frida Karlsson", "Moa Ilar", "Lisa Eriksson", "Emma Ribom",
    ]);
    expect(sl.svenskar.every((a) => a.startnr !== null)).toBe(true);
  });

  it("handles multi-part surnames", () => {
    const html = `<a class="table-row" href="x"><div class="g-lg-1 g-md-1 g-sm-1 justify-center hidden-sm-down gray">12</div>
      <div class="athlete-name">DI CENTA Giorgio</div><span class="country__name-short">SWE</span></a>`;
    expect(parseStartList(html).svenskar).toEqual([{ namn: "Giorgio Di Centa", startnr: 12 }]);
  });

  it("team events: athletes inherit nation from their team row", () => {
    const team = parseStartList(fixture("fis-race-52106-teamsprint.html"));
    expect(team.publicerad).toBe(true);
    expect(team.svenskar.map((a) => a.namn).sort()).toEqual(
      ["Johanna Hagström", "Linn Svahn", "Maja Dahlqvist", "Moa Ilar"],
    );
    expect(team.svenskar).toContainEqual({ namn: "Moa Ilar", startnr: 1 });
  });

  it("unpublished page gives empty list", () => {
    expect(parseStartList(fixture("fis-error-page.html"))).toEqual({ publicerad: false, svenskar: [] });
    expect(parseStartList("<html><body><div class='table__body'></div></body></html>"))
      .toEqual({ publicerad: false, svenskar: [] });
  });
});

describe("formatName", () => {
  it.each([
    ["HAGSTROEM Johanna", "Johanna Hagström"],
    ["HAEGGSTROEM Joel", "Joel Häggström"],
    ["SVAHN Linn", "Linn Svahn"],
    ["DI CENTA Giorgio", "Giorgio Di Centa"],
    ["LINDKVIST-FLOETTEN Philip", "Philip Lindkvist-Flötten"],
  ])("%s → %s", (raw, out) => expect(formatName(raw)).toBe(out));
});

describe("raceUrl", () => {
  it("builds FIS URL", () => {
    expect(raceUrl("52084")).toBe("https://www.fis-ski.com/DB/general/results.html?sectorcode=CC&raceid=52084");
  });
});
