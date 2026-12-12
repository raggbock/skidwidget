import type { Race, Sport, TvInfo } from "./model.js";

export interface TvRules {
  serier: { sport: Sport; serie: string; ort?: string; tv: TvInfo[]; kalla: string }[];
  lopp: { raceId: string; tv: TvInfo[]; kalla: string }[];
}

export function applyTv(race: Race, rules: TvRules): Race {
  const lopp = rules.lopp.find((l) => l.raceId === race.id);
  if (lopp) return { ...race, tv: lopp.tv, tvSakerhet: "bekraftad" };
  const matching = rules.serier.filter((s) => s.sport === race.sport && s.serie === race.serie);
  const serie = matching.find((s) => s.ort === race.ort) ?? matching.find((s) => s.ort === undefined);
  if (serie) return { ...race, tv: serie.tv, tvSakerhet: "trolig" };
  return { ...race, tv: null, tvSakerhet: null };
}
