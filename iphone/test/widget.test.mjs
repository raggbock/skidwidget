// Kör widgetens Scriptable-del mot en låtsas-version av Scriptables API.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sw = require("../skidwidget.js");

class Node {
  constructor(kind) { this.kind = kind; this.children = []; }
  addText(t) { const n = new Node("text"); n.text = String(t); this.children.push(n); return n; }
  addStack() { const n = new Node("stack"); this.children.push(n); return n; }
  addImage() { const n = new Node("image"); this.children.push(n); return n; }
  addSpacer() { const n = new Node("spacer"); this.children.push(n); return n; }
  layoutHorizontally() {} layoutVertically() {} centerAlignContent() {} topAlignContent() {}
  setPadding() {} leftAlignText() {} applyFont() {}
}
const texts = (n) => (n.kind === "text" ? [n.text] : n.children.flatMap(texts));
const findText = (n, t) => (n.kind === "text" && n.text === t ? n : n.children.map((c) => findText(c, t)).find(Boolean));

function fakeEnv({ response, failFetch = false, cached = null, family = "large" } = {}) {
  const files = new Map(cached ? [["/docs/skidwidget-cache.json", JSON.stringify(cached)]] : []);
  return {
    ListWidget: class extends Node { constructor() { super("widget"); } },
    Color: Object.assign(function (hex) { return { hex }; }, { dynamic: (a, b) => ({ light: a, dark: b }) }),
    Font: { boldSystemFont: (s) => ({ bold: s }), systemFont: (s) => ({ s }), mediumSystemFont: (s) => ({ m: s }) },
    SFSymbol: { named: () => ({ image: {}, applyFont() {} }) },
    FileManager: { local: () => ({
      documentsDirectory: () => "/docs",
      joinPath: (a, b) => `${a}/${b}`,
      fileExists: (p) => files.has(p),
      readString: (p) => files.get(p),
      writeString: (p, s) => files.set(p, s),
    }) },
    Request: class {
      constructor(url) { this.url = url; }
      async loadJSON() { if (failFetch) throw new Error("offline"); return response; }
    },
    Size: class { constructor(w, h) { this.w = w; this.h = h; } },
    family,
    files,
  };
}

const now = new Date("2026-12-04T10:00:00Z");
const race = (o) => ({
  id: "r", sport: "langd", serie: "Världscupen", ort: "Trondheim", land: "NOR", gren: "10 km klassiskt",
  klass: "Damer", start: "2026-12-04T11:15:00.000Z", startTidKand: true, svenskar: [], startlistaKlar: false,
  tv: [{ kanal: "SVT1", stream: "SVT Play" }], tvSakerhet: "trolig", kalla: "x", ...o,
});
const payload = {
  uppdaterad: "2026-12-04T09:58:00.000Z", fel: {},
  races: [
    race({ id: "a" }),
    race({ id: "b", sport: "skidskytte", ort: "Hochfilzen", gren: "7,5 km sprint", start: "2026-12-04T13:15:00.000Z",
      startlistaKlar: true, svenskar: [{ namn: "Elvira Öberg", startnr: 42 }] }),
    race({ id: "c", start: "2026-12-05T09:15:00.000Z" }),
    race({ id: "d", start: "2026-12-06T09:15:00.000Z" }),
  ],
};

test("large widget: day headers, races, footer; caches response", async () => {
  const env = fakeEnv({ response: payload });
  const w = await sw.buildWidget(env, now);
  const t = texts(w);
  assert.ok(t.includes("Idag") && t.includes("Imorgon") && t.includes("Sön 6 dec"), t.join("|"));
  assert.ok(t.includes("12:15") && t.includes("Hochfilzen · 7,5 km sprint · Damer"));
  assert.ok(t.includes("E. Öberg"));
  assert.ok(t.includes("SVT1 · SVT Play trol."));
  assert.ok(t.includes("Uppdaterad 10:58"));
  assert.equal(JSON.parse(env.files.get("/docs/skidwidget-cache.json")).uppdaterad, payload.uppdaterad);
  assert.ok(w.refreshAfterDate.getTime() - now.getTime() === 30 * 60 * 1000);
});

test("small widget shows only the next race", async () => {
  const t = texts(await sw.buildWidget(fakeEnv({ response: payload, family: "small" }), now));
  assert.ok(t.includes("12:15"));
  assert.ok(!t.includes("14:15"));
});

test("medium widget shows three races", async () => {
  const t = texts(await sw.buildWidget(fakeEnv({ response: payload, family: "medium" }), now));
  assert.deepEqual(t.filter((x) => /^\d\d:\d\d$/.test(x)), ["12:15", "14:15", "10:15"]);
});

test("offline uses cache and colours footer as warning", async () => {
  const old = { ...payload, uppdaterad: "2026-12-03T20:00:00.000Z" };
  const w = await sw.buildWidget(fakeEnv({ failFetch: true, cached: old }), now);
  const footer = findText(w, "Uppdaterad tors 21:00");
  assert.ok(footer, texts(w).join("|"));
  assert.deepEqual(footer.textColor, { light: { hex: sw.COLORS.error[0] }, dark: { hex: sw.COLORS.error[1] } });
});

test("offline with no cache says so instead of crashing", async () => {
  const t = texts(await sw.buildWidget(fakeEnv({ failFetch: true }), now));
  assert.ok(t.includes("Kunde inte hämta lopp"), t.join("|"));
});

test("no upcoming races", async () => {
  const t = texts(await sw.buildWidget(fakeEnv({ response: { ...payload, races: [] } }), now));
  assert.ok(t.includes("Inga lopp kommande 7 dagar"));
});
