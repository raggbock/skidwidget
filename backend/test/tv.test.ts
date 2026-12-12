import { describe, it, expect } from "vitest";
import { applyTv, type TvRules } from "../src/tv.js";
import type { Race } from "../src/model.js";

const race: Race = {
  id: "fis-52091", sport: "langd", serie: "Världscupen", ort: "Ruka", land: "FIN",
  gren: "20km Mass Start Free", klass: "Herrar", start: "2026-11-29T09:00:00.000Z", startTidKand: true,
  svenskar: [], startlistaKlar: false, tv: null, tvSakerhet: null, kalla: "",
};

const rules: TvRules = {
  serier: [{ sport: "langd", serie: "Världscupen", tv: [{ kanal: "Kanal A", stream: "Play A" }], kalla: "https://a" }],
  lopp: [{ raceId: "fis-99", tv: [{ kanal: "Kanal B", stream: null }], kalla: "https://b" }],
};

describe("applyTv", () => {
  it("race exception is confirmed", () => {
    const r = applyTv({ ...race, id: "fis-99" }, rules);
    expect(r.tv).toEqual([{ kanal: "Kanal B", stream: null }]);
    expect(r.tvSakerhet).toBe("bekraftad");
  });

  it("series rule is probable", () => {
    const r = applyTv(race, rules);
    expect(r.tv).toEqual([{ kanal: "Kanal A", stream: "Play A" }]);
    expect(r.tvSakerhet).toBe("trolig");
  });

  it("no rule gives unknown", () => {
    const r = applyTv({ ...race, serie: "VM" }, rules);
    expect(r.tv).toBeNull();
    expect(r.tvSakerhet).toBeNull();
  });
});

describe("applyTv with ort", () => {
  const withOrt: TvRules = {
    serier: [
      { sport: "langd", serie: "Världscupen", ort: "Ulricehamn", tv: [{ kanal: "SVT1", stream: "SVT Play" }], kalla: "s" },
      { sport: "langd", serie: "Världscupen", tv: [{ kanal: "Viaplay Sport", stream: "Viaplay" }], kalla: "v" },
    ],
    lopp: [],
  };

  it("ort-specific rule wins over general series rule", () => {
    expect(applyTv({ ...race, ort: "Ulricehamn" }, withOrt).tv?.[0].kanal).toBe("SVT1");
  });

  it("other orter fall back to series rule", () => {
    expect(applyTv(race, withOrt).tv?.[0].kanal).toBe("Viaplay Sport");
  });
});
