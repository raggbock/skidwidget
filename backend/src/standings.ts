// Världscupställningen (totalt) för längd och skidskytte: topp 10 + alla svenskar,
// och hur många placeringar varje åkare flyttat sig sedan förra gången poängen ändrades.
import * as cheerio from "cheerio";
import type { Sport } from "./model.js";
import { formatName } from "./fis/startlist.js";
import { IBU_BASE } from "./ibu/api.js";

export interface Standing {
  plac: number;
  namn: string;
  nation: string;
  poang: number;
  /** Placeringar upp (+) eller ner (−) i senaste ändringen; null om okänt. */
  andring: number | null;
}

export interface Cup {
  id: string;
  sport: Sport;
  klass: "Damer" | "Herrar";
  rader: Standing[];
  /** När poängen senast ändrades (ISO). andring gäller den ändringen. */
  andrad: string | null;
  /** Placeringarna före senaste ändringen (namn → plac). */
  forra: Record<string, number>;
}

type Raw = Omit<Standing, "andring">;

const TOP = 10;

export interface CupSource {
  id: string;
  sport: Sport;
  klass: Cup["klass"];
  url: string;
  parse: (text: string) => Raw[];
}

/** Säsongen 2026/27 heter 2027 hos FIS och 2627 hos IBU. */
export function cupSources(now: Date): CupSource[] {
  const y = now.getUTCFullYear();
  const end = now.getUTCMonth() >= 6 ? y + 1 : y;
  const fis = String(end);
  const ibu = `${String(end - 1).slice(2)}${String(end).slice(2)}`;
  const fisUrl = (g: string) =>
    `https://www.fis-ski.com/DB/cross-country/cup-standings.html?sectorcode=CC&seasoncode=${fis}&cupcode=WC&disciplinecode=ALL&gendercode=${g}&nationcode=`;
  const ibuUrl = (g: string) => `${IBU_BASE}/CupResults?CupId=BT${ibu}SWRLCP__S${g}TS`;
  return [
    { id: "langd-Damer", sport: "langd", klass: "Damer", url: fisUrl("W"), parse: parseFisStandings },
    { id: "langd-Herrar", sport: "langd", klass: "Herrar", url: fisUrl("M"), parse: parseFisStandings },
    { id: "skidskytte-Damer", sport: "skidskytte", klass: "Damer", url: ibuUrl("W"), parse: parseIbuStandings },
    { id: "skidskytte-Herrar", sport: "skidskytte", klass: "Herrar", url: ibuUrl("M"), parse: parseIbuStandings },
  ];
}

/** FIS cup-standings: första kolumngruppen per rad är totalen (Overall: plac, poäng). */
export function parseFisStandings(html: string): Raw[] {
  const $ = cheerio.load(html);
  const rows: Raw[] = [];
  $("a.table-row").each((_, el) => {
    const row = $(el);
    const nation = row.find(".country__name-short").first().text().trim();
    const overall = row.find(".g-md").first().find(".justify-right");
    const plac = parseInt(overall.eq(0).text().trim(), 10);
    const poang = parseInt(overall.eq(1).text().trim(), 10);
    const raw = row.find(".justify-left.bold").first().text().trim();
    if (!raw || Number.isNaN(plac) || Number.isNaN(poang)) return;
    rows.push({ plac, namn: formatName(raw, nation === "SWE"), nation, poang });
  });
  return rows.sort((a, b) => a.plac - b.plac);
}

export function parseIbuStandings(text: string): Raw[] {
  const data = JSON.parse(text) as { Rows?: { Rank: string | null; Name: string; Nat: string; Score: string | null }[] };
  return (data.Rows ?? []).flatMap((r) => {
    const plac = parseInt(r.Rank ?? "", 10);
    const poang = parseInt(r.Score ?? "", 10);
    return Number.isNaN(plac) || Number.isNaN(poang) ? []
      : [{ plac, namn: formatName(r.Name, r.Nat === "SWE"), nation: r.Nat, poang }];
  });
}

/**
 * Ny ställning ur källan, jämförd med förra. Ändrades poängen räknas förflyttningen mot
 * förra ställningen; annars behålls förra jämförelsen (så pilarna står kvar till nästa lopp).
 */
export function updateCup(src: Pick<CupSource, "id" | "sport" | "klass">, all: Raw[], prev: Cup | null, now: Date): Cup | null {
  if (all.length === 0) return prev;
  const keep = all.filter((r) => r.plac <= TOP || r.nation === "SWE");
  const sig = (rows: { namn: string; poang: number }[]) => rows.map((r) => `${r.namn}:${r.poang}`).join("|");
  const changed = !prev || sig(prev.rader) !== sig(keep);
  const forra = !prev ? {} : changed ? Object.fromEntries(prev.rader.map((r) => [r.namn, r.plac])) : prev.forra;
  const andrad = !prev ? null : changed ? now.toISOString() : prev.andrad;
  return {
    id: src.id, sport: src.sport, klass: src.klass, andrad, forra,
    rader: keep.map((r) => ({ ...r, andring: r.namn in forra ? forra[r.namn] - r.plac : null })),
  };
}

export async function buildStandings(
  now: Date, fetch: (url: string) => Promise<string>, previous: Cup[] | undefined,
): Promise<Cup[]> {
  const cups: Cup[] = [];
  for (const src of cupSources(now)) {
    const prev = previous?.find((c) => c.id === src.id) ?? null;
    let cup: Cup | null = prev;
    try {
      cup = updateCup(src, src.parse(await fetch(src.url)), prev, now);
    } catch {
      // Ställningen är inte kritisk – behåll förra.
    }
    if (cup) cups.push(cup);
  }
  return cups;
}
