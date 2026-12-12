import * as cheerio from "cheerio";
import type { Athlete } from "../model.js";

export interface StartList {
  publicerad: boolean;
  svenskar: Athlete[];
  /** Antal kvartsfinalheat (sprintfinal efter kvalet), annars 0. */
  heats?: number;
}

export function raceUrl(raceId: string): string {
  return `https://www.fis-ski.com/DB/general/results.html?sectorcode=CC&raceid=${raceId}`;
}

const cap = (w: string) =>
  w.toLowerCase().replace(/(^|[-'])(\p{L})/gu, (_, p, c) => p + c.toUpperCase());

/**
 * "ANDERSSON Ebba" → "Ebba Andersson"; efternamn = inledande ord i versaler.
 * FIS och IBU translittererar å/ä/ö i efternamn (AA/AE/OE): "HAGSTROEM" → "Hagström".
 * Bara för svenskar (svensk=true) – "KLAEBO" ska inte bli "Kläbo". Förnamn rörs inte (Joel, Michael).
 */
export function formatName(raw: string, svensk = true): string {
  const words = raw.trim().split(/\s+/);
  const isUpper = (w: string) => w === w.toUpperCase() && /\p{L}/u.test(w);
  let i = 0;
  while (i < words.length - 1 && isUpper(words[i])) i++;
  const efternamn = words.slice(0, i)
    .map((w) => cap(svensk ? w.replace(/OE/g, "Ö").replace(/AE/g, "Ä").replace(/AA/g, "Å") : w))
    .join(" ");
  const fornamn = words.slice(i).join(" ");
  return [fornamn, efternamn].filter(Boolean).join(" ");
}

export function parseStartList(html: string): StartList {
  const $ = cheerio.load(html);
  const rows = $("a.table-row").filter((_, el) => $(el).find(".athlete-name").length > 0);
  if (rows.length === 0) return { publicerad: false, svenskar: [] };
  const svenskar: Athlete[] = [];
  // Lagtävlingar: nationen står bara på lagraden ("SWEDEN 2"); åkarraderna under har tom nation.
  let lagNation = "";
  // Sprintfinal: efter kvalet grupperas startlistan under "1/4 Final - Heat N".
  // Efter loppet är sidan ett resultat grupperat per utslagningsomgång ("Final - Heat 1",
  // "Semifinal - Heat 1", ...) – då finns inga heat att läsa.
  let heat: number | undefined;
  let heats = 0;
  let resultat = false;
  $("div.table__head, a.table-row").each((_, el) => {
    const row = $(el);
    if (row.is("div.table__head")) {
      const h = row.text().replace(/\s+/g, " ").trim();
      const qf = /^1\/4 Final - Heat (\d+)/i.exec(h);
      if (qf && !resultat) { heat = parseInt(qf[1], 10); heats = Math.max(heats, heat); }
      else if (/Heat \d/i.test(h)) { resultat = true; heat = undefined; }
      return;
    }
    const nation = row.find(".country__name-short").first().text().trim();
    if (row.find(".athlete-name").length === 0) { lagNation = nation; return; }
    if ((nation || lagNation) !== "SWE") return;
    const bib = parseInt(row.find(".justify-center.hidden-sm-down.gray").first().text().trim(), 10);
    const namn = formatName(row.find(".athlete-name").first().text());
    if (svenskar.some((a) => a.namn === namn)) return;
    svenskar.push({ namn, startnr: Number.isNaN(bib) ? null : bib, ...(heat ? { heat } : {}) });
  });
  return { publicerad: true, svenskar, heats: resultat ? 0 : heats };
}
