import { describe, it, expect } from "vitest";
import { sortRaces, type Race } from "../src/model.js";

const race = (id: string, start: string): Race => ({
  id, sport: "langd", serie: "Världscupen", ort: "Ruka", land: "FIN",
  gren: "10km", klass: "Damer", start, startTidKand: true,
  svenskar: [], startlistaKlar: false, tv: null, tvSakerhet: null, kalla: "",
});

describe("sortRaces", () => {
  it("orders by start then id", () => {
    const out = sortRaces([
      race("b", "2026-12-05T10:00:00.000Z"),
      race("a", "2026-12-04T12:00:00.000Z"),
      race("c", "2026-12-05T10:00:00.000Z"),
    ]);
    expect(out.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
});
