import { handleRaces } from "../src/handlers.js";
import { readPayload } from "../src/store.js";

export function GET(): Promise<Response> {
  return handleRaces({ readPayload });
}
