import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseCalendar, calendarUrl } from "../src/fis/calendar.js";

const html = readFileSync(new URL("./fixtures/fis-calendar-wc-2027.html", import.meta.url), "utf8");

describe("parseCalendar", () => {
  const events = parseCalendar(html);

  it("parses Ruka", () => {
    expect(events).toContainEqual({
      eventId: "63002", ort: "Ruka", land: "FIN", kategori: "WC",
      datumFran: "2026-11-27", datumTill: "2026-11-29",
    });
  });

  it("handles year rollover", () => {
    const lr = events.find((e) => e.ort === "Les Rousses");
    expect(lr?.datumFran).toBe("2027-01-01");
    expect(lr?.kategori).toBe("SWC");
  });

  it("parses all events without duplicates", () => {
    expect(events.length).toBeGreaterThanOrEqual(12);
    expect(new Set(events.map((e) => e.eventId)).size).toBe(events.length);
  });

  it("parses single-day and cross-month ranges", () => {
    const snippet = (date: string) => `<div class="g-row">
      <a class="pl-1 g-lg-4" href="x?eventid=1&seasoncode=2027">${date}</a>
      <a class="g-lg-7 g-md-7 hidden-sm-down" href="x?eventid=1"><div class="clip bold font_md_large">Ort</div></a>
      <a href="x?eventid=1"><span class="country__name-short">NOR</span></a>
      <a class="g-lg-7 g-md-7 g-sm-6 hidden-xs justify-left" href="x?eventid=1"><div class="clip">WC • INT</div></a></div>`;
    expect(parseCalendar(snippet("16 Mar 2027"))[0]).toMatchObject({ datumFran: "2027-03-16", datumTill: "2027-03-16" });
    expect(parseCalendar(snippet("30 Dec 2026-01 Jan 2027"))[0]).toMatchObject({ datumFran: "2026-12-30", datumTill: "2027-01-01" });
    expect(parseCalendar(snippet("28 Feb-02 Mar 2027"))[0]).toMatchObject({ datumFran: "2027-02-28", datumTill: "2027-03-02" });
  });
});

describe("calendarUrl", () => {
  it("builds FIS URL", () => {
    expect(calendarUrl(2027, "WC")).toBe(
      "https://www.fis-ski.com/DB/cross-country/calendar-results.html?sectorcode=CC&seasoncode=2027&categorycode=WC",
    );
  });
});
