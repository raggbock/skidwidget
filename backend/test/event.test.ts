import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseEventRaces, eventUrl } from "../src/fis/event.js";

const html = readFileSync(new URL("./fixtures/fis-event-63002.html", import.meta.url), "utf8");

const row = (opts: { iso?: string; date?: string; time?: string; cancelled?: boolean }) => `
<div class="table-row reset-padding">
  <a href="https://www.fis-ski.com/DB/general/results.html?sectorcode=CC&amp;raceid=99">
    <span class="status__item status__item_selected" title="Data available">D</span>
    ${opts.cancelled
      ? '<span class="status__item status__item_selected" title="Cancelled">C</span>'
      : '<span class="status__item" title="Not cancelled">C</span>'}
  </a>
  <div class="timezone-time" data-date="${opts.date ?? "2027-01-01"}" data-time="${opts.time ?? ""}"
       data-timezone="Europe/Paris" ${opts.iso ? `data-iso-date="${opts.iso}"` : ""}>x</div>
  <a class="g-sm-8 g-xs-9 hidden-md-up" href="x?raceid=99"><div class="clip">10km Mass Start Classic</div>
    <div class="g-xs-12 justify-left">WC</div><div class="gender__item gender__item_l">X</div></a>
</div>`;

describe("parseEventRaces", () => {
  const races = parseEventRaces(html);

  it("parses men's 20km mass start in Ruka as UTC", () => {
    expect(races).toContainEqual({
      raceId: "52091", datum: "2026-11-29", start: "2026-11-29T09:00:00.000Z",
      gren: "20km Mass Start Free", kategori: "WC", kon: "M", installt: false,
    });
  });

  it("keeps sprint qualifications", () => {
    expect(races).toContainEqual(expect.objectContaining({
      raceId: "52086", datum: "2026-11-28", start: "2026-11-28T07:45:00.000Z", kategori: "SPWQ", kon: "W",
    }));
  });

  it("parses all 8 races once each", () => {
    expect(races.map((r) => r.raceId).sort()).toEqual(
      ["52084", "52085", "52086", "52087", "52088", "52089", "52090", "52091"],
    );
  });

  it("converts across DST change", () => {
    const [r] = parseEventRaces(row({ date: "2027-03-28", time: "10:00", iso: "2027-03-28T10:00:00+02:00" }));
    expect(r.start).toBe("2027-03-28T08:00:00.000Z");
  });

  it("uses full date from data-date across new year", () => {
    const [r] = parseEventRaces(row({ date: "2027-01-01", time: "12:00", iso: "2027-01-01T12:00:00+01:00" }));
    expect(r).toMatchObject({ datum: "2027-01-01", start: "2027-01-01T11:00:00.000Z", kon: "X" });
  });

  it("missing time gives start null", () => {
    const [r] = parseEventRaces(row({ date: "2027-01-02" }));
    expect(r).toMatchObject({ datum: "2027-01-02", start: null });
  });

  it("flags cancelled races", () => {
    const [r] = parseEventRaces(row({ time: "12:00", iso: "2027-01-01T12:00:00+01:00", cancelled: true }));
    expect(r.installt).toBe(true);
  });
});

describe("parseEventRaces without published start times", () => {
  const races = parseEventRaces(readFileSync(new URL("./fixtures/fis-event-63001-no-times.html", import.meta.url), "utf8"));

  it("still finds the races, dated but without start time", () => {
    expect(races).toHaveLength(8);
    expect(races.find((r) => r.raceId === "52110")).toMatchObject({
      raceId: "52110", datum: "2027-01-01", start: null, gren: "1.3km Sprint Qualification Classic", kon: "W",
    });
  });
});

describe("eventUrl", () => {
  it("builds FIS URL", () => {
    expect(eventUrl("63002", 2027)).toBe(
      "https://www.fis-ski.com/DB/general/event-details.html?sectorcode=CC&eventid=63002&seasoncode=2027",
    );
  });
});
