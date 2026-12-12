// Publik: färsk loppdata när appen öppnas (CDN-cachad i 4 min). Skriver bara vid ändring.
import { handleFresh } from "../src/handlers.js";
import { readPayload, writePayload } from "../src/store.js";
import { buildPayload, httpFetch } from "../src/build.js";
import rules from "../src/tv-rules.json" with { type: "json" };
import type { TvRules } from "../src/tv.js";

export const maxDuration = 60;

export function GET(req: Request): Promise<Response> {
  return handleFresh(req, {
    readPayload, writePayload,
    build: (prev) => buildPayload(new Date(), httpFetch, rules as TvRules, prev),
  });
}
