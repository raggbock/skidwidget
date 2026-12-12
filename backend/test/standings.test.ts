import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { buildStandings, cupSources, parseFisStandings, parseIbuStandings, updateCup } from "../src/standings.js";

const fixture = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

describe("standings parsers", () => {
  it("FIS: overall rank and points, Swedish names with å/ä/ö", () => {
    const rows = parseFisStandings(fixture("fis-cup-standings-w.html"));
    expect(rows[0]).toEqual({ plac: 1, namn: "Linn Svahn", nation: "SWE", poang: 634 });
    expect(rows.find((r) => r.namn === "Johanna Hagström")).toMatchObject({ plac: 23, poang: 176 });
  });

  it("IBU: total score", () => {
    const rows = parseIbuStandings(fixture("ibu-cup-smts.json"));
    expect(rows.find((r) => r.namn === "Sebastian Samuelsson")).toMatchObject({ plac: 5, poang: 254 });
  });

  it("season ids for FIS and IBU", () => {
    const urls = cupSources(new Date("2026-12-12T12:00:00Z")).map((s) => s.url);
    expect(urls[0]).toContain("seasoncode=2027");
    expect(urls[0]).toContain("gendercode=W");
    expect(urls[3]).toContain("CupId=BT2627SWRLCP__SMTS");
  });
});

describe("updateCup", () => {
  const src = { id: "langd-Damer", sport: "langd" as const, klass: "Damer" as const };
  const row = (plac: number, namn: string, poang: number, nation = "SWE") => ({ plac, namn, nation, poang });
  const t1 = new Date("2026-12-12T10:00:00Z"), t2 = new Date("2026-12-12T18:00:00Z"), t3 = new Date("2026-12-12T19:00:00Z");

  it("keeps top 10 and all Swedes; first snapshot has no change", () => {
    const all = Array.from({ length: 30 }, (_, i) => row(i + 1, `A${i + 1}`, 300 - i, i === 24 ? "SWE" : "NOR"));
    const cup = updateCup(src, all, null, t1)!;
    expect(cup.rader.map((r) => r.plac)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 25]);
    expect(cup.andrad).toBeNull();
    expect(cup.rader.every((r) => r.andring === null)).toBe(true);
  });

  it("points changed: movement against the previous standings, kept until the next change", () => {
    const before = updateCup(src, [row(1, "Linn Svahn", 500), row(2, "Frida Karlsson", 480), row(14, "Moa Ilar", 200)], null, t1)!;
    const after = updateCup(src, [row(1, "Frida Karlsson", 580), row(2, "Linn Svahn", 540), row(9, "Moa Ilar", 260)], before, t2)!;
    expect(after.andrad).toBe(t2.toISOString());
    expect(after.rader.map((r) => [r.namn, r.andring])).toEqual([["Frida Karlsson", 1], ["Linn Svahn", -1], ["Moa Ilar", 5]]);
    const same = updateCup(src, [row(1, "Frida Karlsson", 580), row(2, "Linn Svahn", 540), row(9, "Moa Ilar", 260)], after, t3)!;
    expect(same.andrad).toBe(t2.toISOString());
    expect(same.rader.map((r) => r.andring)).toEqual([1, -1, 5]);
  });

  it("a failing or empty source keeps the previous standings", async () => {
    const prev = updateCup(src, [row(1, "Linn Svahn", 500)], null, t1)!;
    expect(updateCup(src, [], prev, t2)).toBe(prev);
    const cups = await buildStandings(t2, async () => { throw new Error("down"); }, [prev]);
    expect(cups).toEqual([prev]);
  });
});
