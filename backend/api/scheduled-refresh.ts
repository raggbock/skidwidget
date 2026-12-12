// Körs av Vercel Schedules varje timme (privat funktion) som reserv. GitHub Actions anropar /api/refresh var 5:e minut.
import { handleSchedule } from "@vercel/schedules";
import { runRefresh } from "../src/handlers.js";
import { readPayload, writePayload } from "../src/store.js";
import { buildPayload, httpFetch } from "../src/build.js";
import rules from "../src/tv-rules.json" with { type: "json" };
import type { TvRules } from "../src/tv.js";

export const POST = handleSchedule(async () => {
  const { ok, payload } = await runRefresh({
    readPayload, writePayload,
    build: (prev) => buildPayload(new Date(), httpFetch, rules as TvRules, prev),
  });
  console.log(`refresh: ${payload.races.length} lopp, fel: ${JSON.stringify(payload.fel)}`);
  if (!ok) throw new Error("refresh misslyckades");
});
