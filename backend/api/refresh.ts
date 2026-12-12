// POST med Bearer-token. Anropas av GitHub Actions var 5:e minut: uppdaterar och skickar notiser.
import { handleRefresh } from "../src/handlers.js";
import { readPayload, writePayload } from "../src/store.js";
import { buildPayload, httpFetch } from "../src/build.js";
import { liveFor } from "../src/handlers.js";
import { ibuFreshFetch } from "../src/ibu/api.js";
import { runNotify } from "../src/notify.js";
import { broadcast, readSent, writeSent } from "../src/push.js";
import rules from "../src/tv-rules.json" with { type: "json" };
import type { TvRules } from "../src/tv.js";

export const maxDuration = 60;

export function POST(req: Request): Promise<Response> {
  return handleRefresh(req, {
    token: process.env.REFRESH_TOKEN ?? "",
    readPayload,
    writePayload,
    build: (prev) => buildPayload(new Date(), httpFetch, rules as TvRules, prev),
    after: async (p) => {
      const r = await runNotify({
        races: async () => p.races,
        live: (race) => liveFor(race, httpFetch, Date.now(), ibuFreshFetch),
        readSent, writeSent, broadcast,
      });
      console.log(`notify: ${r.skickade.join(", ") || "inget att skicka"}`);
    },
  });
}
