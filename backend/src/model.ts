import type { Cup } from "./standings.js";

export type Sport = "langd" | "skidskytte";

export interface Athlete {
  namn: string;
  startnr: number | null;
  /** Sprintfinal: kvartsfinalheat (1–5) och ungefärlig heatstart (ISO UTC). */
  heat?: number;
  heatTid?: string;
}

export interface TvInfo {
  kanal: string;
  stream: string | null;
}

export interface Race {
  id: string;
  sport: Sport;
  serie: string;
  ort: string;
  land: string;
  gren: string;
  klass: "Damer" | "Herrar" | "Mixed";
  start: string;
  startTidKand: boolean;
  svenskar: Athlete[];
  startlistaKlar: boolean;
  tv: TvInfo[] | null;
  tvSakerhet: "bekraftad" | "trolig" | null;
  kalla: string;
}

export interface RacesPayload {
  uppdaterad: string | null;
  races: Race[];
  fel: Partial<Record<"fis" | "ibu", string>>;
  /** Världscupställningen totalt (längd och skidskytte, damer och herrar). */
  stallning?: Cup[];
  /** Hur många skrivningar som berodde på ändrad data i dag (UTC) – skyddar Blob-kvoten. */
  skriv?: { dag: string; antal: number };
}

export function sortRaces(races: Race[]): Race[] {
  return [...races].sort(
    (a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id),
  );
}
