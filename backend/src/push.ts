// Webbpush: prenumerationer och utskick. Lagring i Vercel Blob under en sökväg som härleds
// ur den hemliga VAPID-nyckeln (butiken är publik, så adressen får inte gå att gissa).
import { createHash } from "node:crypto";
import { get, put } from "@vercel/blob";
import * as webpush from "web-push";
import type { Message, Sent } from "./notify.js";

export interface Subscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

const MAX_SUBS = 100;
/** Bara riktiga pushtjänster – annars kan vem som helst få oss att POST:a till valfri adress. */
const PUSH_HOSTS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

export function isValidSubscription(x: unknown): x is Subscription {
  const s = x as Subscription;
  if (!s || typeof s.endpoint !== "string" || s.endpoint.length > 1000) return false;
  if (typeof s.keys?.p256dh !== "string" || typeof s.keys?.auth !== "string") return false;
  let url: URL;
  try { url = new URL(s.endpoint); } catch { return false; }
  return url.protocol === "https:" && PUSH_HOSTS.some((re) => re.test(url.hostname));
}

/** Lägg till (eller ersätt) en prenumeration; äldsta faller bort över taket. */
export function addSub(subs: Subscription[], s: Subscription): Subscription[] {
  const clean: Subscription = { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
  return [...subs.filter((x) => x.endpoint !== s.endpoint), clean].slice(-MAX_SUBS);
}

export const removeSub = (subs: Subscription[], endpoint: string) => subs.filter((x) => x.endpoint !== endpoint);

// ---------- Vercel-beroenden ----------

function vapid() {
  const publicKey = process.env.VAPID_PUBLIC_KEY ?? "";
  const privateKey = process.env.VAPID_PRIVATE_KEY ?? "";
  if (!publicKey || !privateKey) throw new Error("VAPID-nycklar saknas");
  return { publicKey, privateKey };
}

export const publicKey = () => vapid().publicKey;

const path = (name: string) =>
  `push/${createHash("sha256").update(vapid().privateKey).digest("hex").slice(0, 32)}/${name}.json`;

async function readJson<T>(name: string, fallback: T): Promise<T> {
  const res = await get(path(name), { access: "public", useCache: false });
  if (!res || res.statusCode !== 200) return fallback;
  return JSON.parse(await new Response(res.stream).text()) as T;
}

async function writeJson(name: string, data: unknown): Promise<void> {
  await put(path(name), JSON.stringify(data), {
    access: "public", addRandomSuffix: false, allowOverwrite: true,
    contentType: "application/json", cacheControlMaxAge: 60,
  });
}

export const readSubs = () => readJson<Subscription[]>("subs", []);
export const writeSubs = (s: Subscription[]) => writeJson("subs", s);
export const readSent = () => readJson<Sent>("sent", {});
export const writeSent = (s: Sent) => writeJson("sent", s);

/** Skickar till alla; prenumerationer som pushtjänsten säger är borta (404/410) tas bort. */
export async function broadcast(m: Message): Promise<void> {
  const { publicKey, privateKey } = vapid();
  webpush.setVapidDetails("https://skidwidget.vercel.app", publicKey, privateKey);
  const subs = await readSubs();
  const gone: string[] = [];
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification(s, JSON.stringify(m), { TTL: 3 * 3600, urgency: "normal" });
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) gone.push(s.endpoint);
    }
  }));
  if (gone.length) await writeSubs(subs.filter((s) => !gone.includes(s.endpoint)));
}
