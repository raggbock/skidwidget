import { handlePush } from "../src/handlers.js";
import { publicKey, readSubs, writeSubs } from "../src/push.js";

const deps = { publicKey, readSubs, writeSubs };
export const GET = (req: Request) => handlePush(req, deps);
export const POST = (req: Request) => handlePush(req, deps);
export const DELETE = (req: Request) => handlePush(req, deps);
