// Kör en riktig hämtning mot FIS + IBU och skriver ut en sammanfattning. Kör: npx tsx scripts/live-run.ts
import { buildPayload, httpFetch } from "../src/build.js";
import rules from "../src/tv-rules.json" with { type: "json" };
import type { TvRules } from "../src/tv.js";

const t0 = Date.now();
let n = 0;
const p = await buildPayload(new Date(), async (u) => { n++; return httpFetch(u); }, rules as TvRules, null);
console.log(`${n} anrop, ${((Date.now() - t0) / 1000).toFixed(1)} s, fel: ${JSON.stringify(p.fel)}`);
for (const r of p.races) {
  const t = new Date(r.start).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm", weekday: "short", hour: "2-digit", minute: "2-digit" });
  const sv = r.startlistaKlar ? (r.svenskar.map((a) => a.namn).join(", ") || "inga svenskar") : "startlista ej klar";
  console.log(`${t}  ${r.sport.padEnd(10)} ${r.ort} · ${r.gren} · ${r.klass} | ${sv} | ${r.tv?.map((x) => x.kanal).join("/") ?? "okänd"}`);
}
