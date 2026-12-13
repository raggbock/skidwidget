import { handleLive } from "../src/handlers.js";
import { readPayload } from "../src/store.js";
import { httpFetch } from "../src/build.js";
import { ibuFreshFetch } from "../src/ibu/api.js";
import { ibuLiveSnapshot } from "../src/ibu/splits.js";

export function GET(req: Request): Promise<Response> {
  return handleLive(req, { readPayload, fetch: httpFetch, fetchFresh: ibuFreshFetch, ibuLive: ibuLiveSnapshot });
}
