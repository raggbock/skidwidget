// Skidwidget för Scriptable (iPhone). Visar kommande lopp i längdskidor och skidskytte:
// starttid (svensk tid), svenskar och tv-kanal. Data från samma backend som Android-widgeten.
// Installera: klistra in hela filen som ett nytt skript i Scriptable och lägg till en
// Scriptable-widget (liten, mellan eller stor) som kör skriptet.

const API_URL = "https://skidwidget.vercel.app/api/races";
const ZONE = "Europe/Stockholm";
const STALE_MS = 6 * 60 * 60 * 1000;
const REFRESH_MS = 30 * 60 * 1000;
const CACHE_FILE = "skidwidget-cache.json";

// [ljust läge, mörkt läge]
const COLORS = {
  bg: ["#FFFFFF", "#1C1C1E"],
  text: ["#1C1C1E", "#FFFFFF"],
  muted: ["#6B6B70", "#A1A1A6"],
  accent: ["#0B5CAD", "#7DB8FF"],
  error: ["#B3261E", "#F2B8B5"],
};

// ---------- Rena funktioner (testas i Node) ----------

const hhmm = new Intl.DateTimeFormat("sv-SE", { timeZone: ZONE, hour: "2-digit", minute: "2-digit", hour12: false });
const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const weekday = new Intl.DateTimeFormat("sv-SE", { timeZone: ZONE, weekday: "short" });
const month = new Intl.DateTimeFormat("sv-SE", { timeZone: ZONE, month: "short" });
const noDot = (s) => s.replace(/\.$/, "");
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function formatTime(race) {
  return race.startTidKand ? hhmm.format(new Date(race.start)) : "Tid ej klar";
}

function formatTv(race) {
  if (!race.tv || race.tv.length === 0) return "Okänd kanal";
  const text = race.tv.map((t) => [t.kanal, t.stream].filter(Boolean).join(" · ")).join(" / ");
  return race.tvSakerhet === "trolig" ? `${text} trol.` : text;
}

function shortName(namn) {
  const parts = namn.trim().split(" ");
  return parts.length < 2 ? namn : `${parts[0].charAt(0)}. ${parts.slice(1).join(" ")}`;
}

function formatSvenskar(race, max) {
  if (!race.startlistaKlar) return "Startlista ej klar";
  if (race.svenskar.length === 0) return "Inga svenskar";
  const shown = race.svenskar.slice(0, max).map((a) => shortName(a.namn)).join(", ");
  const rest = race.svenskar.length - max;
  return rest > 0 ? `${shown} +${rest}` : shown;
}

const localDay = (d) => ymd.format(d);

function formatUpdated(payload, now) {
  if (!payload.uppdaterad) return "Ej uppdaterad";
  const upd = new Date(payload.uppdaterad);
  const day = localDay(upd) === localDay(now) ? "" : `${noDot(weekday.format(upd))} `;
  const failed = [];
  if (payload.fel && payload.fel.fis) failed.push("längd");
  if (payload.fel && payload.fel.ibu) failed.push("skidskytte");
  const suffix = failed.length ? ` · ${failed.join(" och ")} ej uppdaterad` : "";
  return `Uppdaterad ${day}${hhmm.format(upd)}${suffix}`;
}

function hasProblem(payload, now) {
  if (!payload.uppdaterad) return true;
  const stale = now.getTime() - Date.parse(payload.uppdaterad) > STALE_MS;
  return stale || Object.keys(payload.fel || {}).length > 0;
}

const byStart = (a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Lopp som inte startade för mer än 2 h sedan, sorterade. */
function upcoming(races, now) {
  const cutoff = now.getTime() - 2 * 60 * 60 * 1000;
  return races.filter((r) => Date.parse(r.start) > cutoff).sort(byStart);
}

/** [["2026-12-04", [lopp…]], …] i svensk dag. */
function groupByDay(races) {
  const groups = new Map();
  for (const r of [...races].sort(byStart)) {
    const d = localDay(new Date(r.start));
    if (!groups.has(d)) groups.set(d, []);
    groups.get(d).push(r);
  }
  return [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
}

function dayLabel(day, now) {
  const today = localDay(now);
  const tomorrow = localDay(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  if (day === today) return "Idag";
  if (day === tomorrow) return "Imorgon";
  const noon = new Date(`${day}T12:00:00Z`);
  return `${cap(noDot(weekday.format(noon)))} ${Number(day.slice(8))} ${noDot(month.format(noon))}`;
}

// ---------- Scriptable-delen ----------

async function loadPayload(env) {
  const fm = env.FileManager.local();
  const path = fm.joinPath(fm.documentsDirectory(), CACHE_FILE);
  try {
    const req = new env.Request(API_URL);
    req.timeoutInterval = 10;
    const payload = await req.loadJSON();
    if (!payload || !Array.isArray(payload.races)) throw new Error("oväntat svar");
    fm.writeString(path, JSON.stringify(payload));
    return payload;
  } catch (e) {
    return fm.fileExists(path) ? JSON.parse(fm.readString(path)) : null;
  }
}

async function buildWidget(env, now) {
  const color = (pair) => env.Color.dynamic(new env.Color(pair[0]), new env.Color(pair[1]));
  const w = new env.ListWidget();
  w.backgroundColor = color(COLORS.bg);
  w.setPadding(12, 12, 10, 12);
  w.refreshAfterDate = new Date(now.getTime() + REFRESH_MS);

  const text = (parent, s, font, c, lines = 1) => {
    const t = parent.addText(s);
    t.font = font;
    t.textColor = color(c);
    t.lineLimit = lines;
    return t;
  };

  const raceRow = (parent, race, maxSwedes, compact) => {
    const row = parent.addStack();
    row.layoutHorizontally();
    row.topAlignContent();
    const time = row.addStack();
    time.size = new env.Size(compact ? 44 : 46, 0);
    text(time, formatTime(race), env.Font.boldSystemFont(14), COLORS.text);
    const sym = env.SFSymbol.named(race.sport === "skidskytte" ? "target" : "figure.skiing.crosscountry");
    if (sym) {
      const img = row.addImage(sym.image);
      img.imageSize = new env.Size(14, 14);
      img.tintColor = color(COLORS.muted);
      row.addSpacer(5);
    }
    const col = row.addStack();
    col.layoutVertically();
    text(col, `${race.ort} · ${race.gren} · ${race.klass}`, env.Font.mediumSystemFont(12), COLORS.text);
    text(col, formatSvenskar(race, maxSwedes), env.Font.systemFont(11), COLORS.accent);
    text(col, formatTv(race), env.Font.systemFont(11), COLORS.muted);
    row.addSpacer();
    parent.addSpacer(4);
  };

  const payload = await loadPayload(env);
  const family = env.family || "large";

  if (!payload) {
    text(w, "Kunde inte hämta lopp", env.Font.mediumSystemFont(13), COLORS.error, 2);
    w.addSpacer();
    return w;
  }

  const races = upcoming(payload.races, now);
  if (races.length === 0) {
    text(w, "Inga lopp kommande 7 dagar", env.Font.systemFont(13), COLORS.text, 2);
  } else if (family === "small") {
    const r = races[0];
    text(w, dayLabel(localDay(new Date(r.start)), now), env.Font.boldSystemFont(11), COLORS.muted);
    text(w, formatTime(r), env.Font.boldSystemFont(22), COLORS.text);
    text(w, `${r.ort} · ${r.klass}`, env.Font.mediumSystemFont(12), COLORS.text);
    text(w, r.gren, env.Font.systemFont(11), COLORS.text);
    text(w, formatSvenskar(r, 2), env.Font.systemFont(11), COLORS.accent, 2);
    text(w, formatTv(r), env.Font.systemFont(11), COLORS.muted);
  } else {
    const limit = family === "medium" ? 3 : 7;
    let shown = 0;
    for (const [day, list] of groupByDay(races)) {
      if (shown >= limit) break;
      if (family !== "medium") text(w, dayLabel(day, now), env.Font.boldSystemFont(11), COLORS.muted);
      for (const r of list) {
        if (shown >= limit) break;
        raceRow(w, r, family === "medium" ? 2 : 3, family === "medium");
        shown++;
      }
    }
  }

  w.addSpacer();
  text(w, formatUpdated(payload, now), env.Font.systemFont(10),
    hasProblem(payload, now) ? COLORS.error : COLORS.muted);
  return w;
}

if (typeof module !== "undefined" && module.exports && typeof config === "undefined") {
  module.exports = {
    COLORS, FORMATTERS: [hhmm, ymd, weekday, month], formatTime, formatTv, formatSvenskar, formatUpdated, hasProblem, upcoming, groupByDay, dayLabel,
    buildWidget,
  };
} else {
  (async () => {
    const env = {
      ListWidget, Color, Font, SFSymbol, FileManager, Request, Size,
      family: config.widgetFamily || "large",
    };
    const widget = await buildWidget(env, new Date());
    if (config.runsInWidget) Script.setWidget(widget);
    else await widget.presentLarge();
    Script.complete();
  })();
}
