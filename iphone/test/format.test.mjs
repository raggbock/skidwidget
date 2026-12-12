import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sw = require("../skidwidget.js");

const race = (o = {}) => ({
  id: "fis-1", sport: "langd", serie: "Världscupen", ort: "Trondheim", land: "NOR",
  gren: "10 km klassiskt", klass: "Damer", start: "2026-12-04T08:30:00.000Z", startTidKand: true,
  svenskar: [], startlistaKlar: false, tv: [{ kanal: "Viaplay Sport", stream: "Viaplay" }],
  tvSakerhet: "trolig", kalla: "x", ...o,
});

test("formatTime: Stockholm time, also across DST and midnight", () => {
  assert.equal(sw.formatTime(race()), "09:30");
  assert.equal(sw.formatTime(race({ start: "2027-03-28T10:00:00.000Z" })), "12:00"); // sommartid
  assert.equal(sw.formatTime(race({ start: "2026-12-04T23:15:00.000Z" })), "00:15");
  assert.equal(sw.formatTime(race({ startTidKand: false })), "Tid ej klar");
});

test("formatTv", () => {
  assert.equal(sw.formatTv(race()), "Viaplay Sport · Viaplay trol.");
  assert.equal(sw.formatTv(race({ tvSakerhet: "bekraftad" })), "Viaplay Sport · Viaplay");
  assert.equal(sw.formatTv(race({ tv: null })), "Okänd kanal");
  assert.equal(sw.formatTv(race({ tv: [] })), "Okänd kanal");
  assert.equal(
    sw.formatTv(race({ tv: [{ kanal: "SVT1", stream: null }, { kanal: null, stream: "SVT Play" }], tvSakerhet: "bekraftad" })),
    "SVT1 / SVT Play",
  );
});

test("formatSvenskar", () => {
  assert.equal(sw.formatSvenskar(race(), 2), "Startlista ej klar");
  assert.equal(sw.formatSvenskar(race({ startlistaKlar: true }), 2), "Inga svenskar");
  const sv = ["Ebba Andersson", "Frida Karlsson", "Jonna Sundling", "Linn Svahn"].map((namn) => ({ namn, startnr: 1 }));
  assert.equal(sw.formatSvenskar(race({ startlistaKlar: true, svenskar: sv }), 2), "E. Andersson, F. Karlsson +2");
  assert.equal(sw.formatSvenskar(race({ startlistaKlar: true, svenskar: sv.slice(0, 1) }), 2), "E. Andersson");
  assert.equal(
    sw.formatSvenskar(race({ startlistaKlar: true, svenskar: [{ namn: "Anna-Karin Heijdenberg", startnr: 3 }] }), 2),
    "A. Heijdenberg",
  );
});

const now = new Date("2026-12-04T10:00:00Z");
const payload = (o = {}) => ({ uppdaterad: "2026-12-04T09:58:00.000Z", races: [race()], fel: {}, ...o });

test("formatUpdated and hasProblem", () => {
  assert.equal(sw.formatUpdated(payload(), now), "Uppdaterad 10:58");
  assert.equal(sw.formatUpdated(payload({ uppdaterad: "2026-12-02T17:00:00.000Z" }), now), "Uppdaterad ons 18:00");
  assert.equal(sw.formatUpdated(payload({ fel: { fis: "x", ibu: "y" } }), now),
    "Uppdaterad 10:58 · längd och skidskytte ej uppdaterad");
  assert.equal(sw.formatUpdated(payload({ uppdaterad: null }), now), "Ej uppdaterad");
  assert.equal(sw.hasProblem(payload(), now), false);
  assert.equal(sw.hasProblem(payload({ uppdaterad: "2026-12-04T03:59:00.000Z" }), now), true);
  assert.equal(sw.hasProblem(payload({ fel: { ibu: "x" } }), now), true);
  assert.equal(sw.hasProblem(payload({ uppdaterad: null }), now), true);
});

test("upcoming drops races started more than 2 h ago, sorted", () => {
  const rs = [
    race({ id: "c", start: "2026-12-04T12:00:00.000Z" }),
    race({ id: "old", start: "2026-12-04T07:59:00.000Z" }),
    race({ id: "a", start: "2026-12-04T08:30:00.000Z" }),
  ];
  assert.deepEqual(sw.upcoming(rs, now).map((r) => r.id), ["a", "c"]);
});

test("groupByDay and dayLabel use Stockholm dates", () => {
  const rs = [race({ id: "late", start: "2026-12-04T23:30:00.000Z" }), race({ id: "x" })];
  const g = sw.groupByDay(rs);
  assert.deepEqual(g.map(([d, l]) => [d, l.map((r) => r.id)]), [["2026-12-04", ["x"]], ["2026-12-05", ["late"]]]);
  assert.equal(sw.dayLabel("2026-12-04", now), "Idag");
  assert.equal(sw.dayLabel("2026-12-05", now), "Imorgon");
  assert.equal(sw.dayLabel("2026-12-07", now), "Mån 7 dec");
});

test("every date formatter is locked to Europe/Stockholm, not the phone's zone", () => {
  assert.ok(sw.FORMATTERS.length >= 4);
  for (const f of sw.FORMATTERS) assert.equal(f.resolvedOptions().timeZone, "Europe/Stockholm");
});
