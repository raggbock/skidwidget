import { describe, it, expect } from "vitest";
import { readFromUrl } from "../src/store.js";

const res = (status: number, body = "") => new Response(body, { status });

describe("readFromUrl", () => {
  it("returns payload on 200", async () => {
    const p = await readFromUrl("https://b/races.json", async () => res(200, '{"uppdaterad":"x","races":[],"fel":{}}'));
    expect(p?.uppdaterad).toBe("x");
  });
  it("returns null on 404", async () => {
    expect(await readFromUrl("https://b/races.json", async () => res(404))).toBeNull();
  });
  it("throws on 5xx", async () => {
    await expect(readFromUrl("https://b/races.json", async () => res(503))).rejects.toThrow("503");
  });
});
