// Lokal testserver: bygger payload från sparade FIS-sidor och flyttar tiderna till idag.
// Kör: npx tsx scripts/dev-server.ts  →  http://localhost:8787 (PWA) och /api/races
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { buildPayload } from "../src/build.js";
import { calendarUrl } from "../src/fis/calendar.js";
import { eventUrl } from "../src/fis/event.js";
import { raceUrl } from "../src/fis/startlist.js";
import { competitionsUrl, eventsUrl, resultsUrl } from "../src/ibu/api.js";
import { handleLive } from "../src/handlers.js";
import { sortRaces, type Race } from "../src/model.js";
import { buildStandings, cupSources } from "../src/standings.js";

const fx = (n: string) => readFileSync(new URL(`../test/fixtures/${n}`, import.meta.url), "utf8");
const pages: Record<string, string> = {
  [calendarUrl(2027, "WC")]: fx("fis-calendar-wc-2027.html"),
  [eventUrl("63002", 2027)]: fx("fis-event-63002.html"),
  [raceUrl("52084")]: fx("fis-race-52084.html"),
  [eventsUrl("2627")]: fx("ibu-events-2627.json"),
  [competitionsUrl("BT2627SWRLCP02")]: fx("ibu-competitions-cp02.json"),
  [resultsUrl("BT2627SWRLCP02SWSP")]: fx("ibu-results-cp01swsp.json"),
};
const fallback = (u: string) =>
  u.includes("/Competitions") ? "[]" : u.includes("/Results") ? '{"Results":[]}' : "<html></html>";
const fakeNow = new Date("2026-11-26T12:00:00Z");
const payload = await buildPayload(fakeNow, async (u) => pages[u] ?? fallback(u),
  { serier: [{ sport: "langd", serie: "Världscupen", tv: [{ kanal: "Testkanal", stream: "Testplay" }], kalla: "dev" }], lopp: [] }, null);
const shift = Date.now() - Date.parse("2026-11-27T08:00:00Z");
payload.races = payload.races.map((r) => ({ ...r, start: new Date(Date.parse(r.start) + shift).toISOString() }));
payload.uppdaterad = new Date().toISOString();
// DEV_PAYLOAD=fil.json: servera en sparad payload (t.ex. från en riktig hämtning) i stället.
if (process.env.DEV_PAYLOAD) Object.assign(payload, JSON.parse(readFileSync(process.env.DEV_PAYLOAD, "utf8")));

// Sprintfinaler: damernas pågår (sparad FIS livetiming), herrarnas börjar snart med heat per svensk.
const sprint = (id: string, klass: "Damer" | "Herrar", minutes: number, svenskar: Race["svenskar"]): Race => ({
  id, sport: "langd", serie: "Världscupen", ort: "Davos", land: "SUI", gren: "1,2 km sprint final fri stil", klass,
  start: new Date(Date.now() + minutes * 60_000).toISOString(), startTidKand: true, svenskar, startlistaKlar: true,
  tv: null, tvSakerhet: null, kalla: raceUrl(id.replace("fis-", "")),
});
payload.races.push(
  sprint("fis-52104", "Damer", -20, [{ namn: "Linn Svahn", startnr: 3, heat: 2 }]),
  sprint("fis-52105", "Herrar", 30, [
    { namn: "Emil Danielsson", startnr: 12, heat: 5, heatTid: new Date(Date.now() + 46 * 60_000).toISOString() },
    { namn: "Marcus Grate", startnr: 30, heat: 1, heatTid: new Date(Date.now() + 30 * 60_000).toISOString() },
  ]),
);
// Distanslopp som pågår: mellantider ur sparad FIS livetiming.
payload.races.push({ ...sprint("fis-52101", "Herrar", -15, [{ namn: "Leo Johansson", startnr: 9 }]), gren: "20 km masstart fri stil" });
payload.races = sortRaces(payload.races);
// Världscupen: sparade ställningar, med påhittade förflyttningar för att se +/−.
const cupPages: Record<string, string> = {};
for (const s of cupSources(new Date())) {
  cupPages[s.url] = s.sport === "langd" ? fx("fis-cup-standings-w.html") : fx("ibu-cup-smts.json");
}
payload.stallning = (await buildStandings(new Date(), async (u) => cupPages[u] ?? "", undefined)).map((c) => ({
  ...c, andrad: new Date().toISOString(),
  rader: c.rader.map((r, i) => ({ ...r, andring: [2, 0, -1, 5, 0, -3][i % 6] })),
}));

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};

// Liveresultat lokalt: FIS-loppet visar sparat slutresultat.
const livePages: Record<string, string> = {
  ...pages, [raceUrl("52084")]: fx("fis-race-52084-result.html"),
  [raceUrl("52104")]: '<a href="https://live.fis-ski.com/cc-0018/results-pda.htm">Live</a>',
  "https://live.fis-ski.com/cc-0018/main.xml": fx("fis-live-sprint-final-damer.xml"),
  [raceUrl("52101")]: '<a href="https://live.fis-ski.com/cc-0014/results-pda.htm">Live</a>',
  "https://live.fis-ski.com/cc-0014/main.xml": fx("fis-live-mass-start-finished.xml"),
};

createServer(async (req, res) => {
  if (req.url?.startsWith("/api/live")) {
    const r = await handleLive(new Request(`http://localhost${req.url}`), {
      readPayload: async () => payload, fetch: async (u) => livePages[u] ?? fallback(u),
    });
    res.writeHead(r.status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(await r.text());
  } else if (req.url?.startsWith("/api/races") || req.url?.startsWith("/api/fresh")) {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(payload));
  } else {
    const path = req.url === "/" ? "/index.html" : (req.url ?? "").split("?")[0];
    const file = new URL(`../public${path}`, import.meta.url);
    if (path.includes("..") || !existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "Content-Type": types[path.slice(path.lastIndexOf("."))] ?? "application/octet-stream" });
    res.end(readFileSync(file));
  }
}).listen(8787, () => console.log(`dev-server: ${payload.races.length} lopp på http://localhost:8787/api/races`));
