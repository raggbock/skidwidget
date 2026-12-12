// Körs av Vercel Schedules var 15:e minut som reserv (privat funktion). /api/refresh skickar också notiser var 5:e minut.
import { handleSchedule } from "@vercel/schedules";
import { readPayload } from "../src/store.js";
import { httpFetch } from "../src/build.js";
import { liveFor } from "../src/handlers.js";
import { ibuFreshFetch } from "../src/ibu/api.js";
import { runNotify } from "../src/notify.js";
import { broadcast, readSent, writeSent } from "../src/push.js";

export const POST = handleSchedule(async () => {
  const result = await runNotify({
    races: async () => (await readPayload())?.races ?? [],
    live: (r) => liveFor(r, httpFetch, Date.now(), ibuFreshFetch),
    readSent, writeSent, broadcast,
  });
  console.log(`notify: ${result.skickade.join(", ") || "inget att skicka"}`);
});
