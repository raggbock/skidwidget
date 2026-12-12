// Pushnotiser: "snart börjar" före start och resultat när loppet är klart.
// Körs av ett Vercel-schema var 15:e minut (med upp till 15 min fördröjning), därför
// ingen exakt tid i "snart"-notisen och ingen notis vid själva starten.
import type { Race } from "./model.js";
import type { LiveResult, LiveRow } from "./live.js";

export type Kind = "snart" | "klart";
/** Lopp-id → notiser som redan skickats. */
export type Sent = Record<string, Kind[]>;

/** Två körningar kan ligga ~30 min isär; 45 min fönster ger alltid minst en träff. */
export const SOON_MS = 45 * 60 * 1000;
/** Efter så här lång tid slutar vi vänta på resultat. */
export const RESULT_GIVE_UP_MS = 8 * 60 * 60 * 1000;

/** Lopp med svenskar, eller där startlistan inte är klar än (kan få svenskar). */
export function hasSwedes(r: Race): boolean {
  return !r.startlistaKlar || r.svenskar.length > 0;
}

export interface Plan {
  snart: Race[];
  /** Startade lopp vi ska kolla resultat för. */
  kollaResultat: Race[];
}

export function plan(races: Race[], sent: Sent, now: number): Plan {
  const snart: Race[] = [];
  const kollaResultat: Race[] = [];
  for (const r of races) {
    if (!hasSwedes(r)) continue;
    const start = Date.parse(r.start);
    const done = sent[r.id] ?? [];
    if (r.startTidKand && start > now && start - now <= SOON_MS && !done.includes("snart")) snart.push(r);
    if (start <= now && now - start < RESULT_GIVE_UP_MS && !done.includes("klart")) kollaResultat.push(r);
  }
  return { snart, kollaResultat };
}

export interface Message {
  title: string;
  body: string;
  tag: string;
  url: string;
}

const klass = (r: Race) => r.klass.toLowerCase();

const hhmm = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit" });

/** "Jonna Sundling (heat 1 ca 17:00)" för sprintfinaler, annars bara namnet. */
export function withHeat(a: Race["svenskar"][number]): string {
  if (!a.heat) return a.namn;
  return `${a.namn} (heat ${a.heat}${a.heatTid ? ` ca ${hhmm.format(new Date(a.heatTid))}` : ""})`;
}

export function soonMessage(r: Race): Message {
  const tv = r.tv?.map((t) => t.kanal).join("/") ?? null;
  const sv = r.startlistaKlar ? `🇸🇪 ${r.svenskar.map(withHeat).join(", ")}` : "Startlistan är inte klar";
  return {
    title: `Snart börjar ${r.gren}, ${klass(r)}`,
    body: [[r.ort, tv].filter(Boolean).join(" · "), sv].join("\n"),
    tag: `${r.id}-snart`,
    url: "/",
  };
}

function line(x: LiveRow): string {
  const extra = [x.plac === 1 ? x.tid : x.efter ?? x.tid, x.skytte && `(${x.skytte})`].filter(Boolean).join(" ");
  return `${x.plac ?? "–"}. ${x.nation === "SWE" ? "🇸🇪 " : ""}${x.namn}${extra ? ` ${extra}` : ""}`;
}

export function resultMessage(r: Race, res: LiveResult): Message {
  const swedes = res.svenskar.filter((s) => !res.topp.some((t) => t.namn === s.namn));
  return {
    title: `Resultat: ${r.gren}, ${klass(r)}`,
    body: [...res.topp, ...swedes].map(line).join("\n") || "Inga svenskar i mål",
    tag: `${r.id}-klart`,
    url: "/",
  };
}

/** Rensar minnet av skickade notiser för lopp som inte längre finns i listan. */
export function pruneSent(sent: Sent, races: Race[]): Sent {
  const ids = new Set(races.map((r) => r.id));
  return Object.fromEntries(Object.entries(sent).filter(([id]) => ids.has(id)));
}

export interface NotifyDeps {
  races: () => Promise<Race[]>;
  live: (r: Race) => Promise<LiveResult>;
  readSent: () => Promise<Sent>;
  writeSent: (s: Sent) => Promise<unknown>;
  /** Skickar till alla prenumeranter. */
  broadcast: (m: Message) => Promise<unknown>;
  now?: () => number;
}

export async function runNotify(deps: NotifyDeps): Promise<{ skickade: string[] }> {
  const now = (deps.now ?? Date.now)();
  const races = await deps.races();
  // Läs utskickslistan bara när något alls kan bli aktuellt – varje läsning räknas mot Blob-kvoten.
  const maybe = plan(races, {}, now);
  if (maybe.snart.length === 0 && maybe.kollaResultat.length === 0) return { skickade: [] };
  const sent = await deps.readSent();
  const p = plan(races, sent, now);
  if (p.snart.length === 0 && p.kollaResultat.length === 0) return { skickade: [] };

  const skickade: string[] = [];
  const mark = (id: string, k: Kind) => { sent[id] = [...(sent[id] ?? []), k]; skickade.push(`${id}:${k}`); };
  for (const r of p.snart) {
    await deps.broadcast(soonMessage(r));
    mark(r.id, "snart");
  }
  for (const r of p.kollaResultat) {
    let res: LiveResult;
    try { res = await deps.live(r); } catch { continue; } // försök igen nästa körning
    if (res.status !== "klart") continue;
    const hasSwede = res.svenskar.length > 0;
    if (hasSwede) await deps.broadcast(resultMessage(r, res));
    mark(r.id, "klart");
  }
  if (skickade.length) await deps.writeSent(pruneSent(sent, races));
  return { skickade };
}
