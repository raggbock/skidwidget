import { describe, it, expect, vi } from "vitest";
import { addSub, isValidSubscription, removeSub, type Subscription } from "../src/push.js";
import { handlePush } from "../src/handlers.js";

const sub = (endpoint: string): Subscription => ({ endpoint, keys: { p256dh: "p", auth: "a" } });
const apple = "https://web.push.apple.com/abc";

describe("isValidSubscription", () => {
  it.each([
    [sub(apple), true],
    [sub("https://fcm.googleapis.com/fcm/send/x"), true],
    [sub("https://updates.push.services.mozilla.com/wpush/v2/x"), true],
    [sub("https://evil.example/x"), false],
    [sub("http://web.push.apple.com/x"), false],
    [sub("https://push.apple.com.evil.example/x"), false],
    [{ endpoint: apple }, false],
    [null, false],
  ])("%j → %s", (s, ok) => expect(isValidSubscription(s)).toBe(ok));
});

describe("addSub / removeSub", () => {
  it("dedupes by endpoint, strips extra fields, caps at 100", () => {
    const withExtra = { ...sub(apple), extra: "x" } as Subscription;
    expect(addSub([sub(apple)], withExtra)).toEqual([sub(apple)]);
    const many = Array.from({ length: 100 }, (_, i) => sub(`${apple}/${i}`));
    const next = addSub(many, sub(`${apple}/new`));
    expect(next).toHaveLength(100);
    expect(next.at(-1)!.endpoint).toBe(`${apple}/new`);
    expect(removeSub(next, `${apple}/new`)).toHaveLength(99);
  });
});

describe("handlePush", () => {
  const deps = () => ({
    publicKey: () => "PUB",
    readSubs: vi.fn(async () => [] as Subscription[]),
    writeSubs: vi.fn(async () => {}),
  });
  const req = (method: string, body?: unknown) =>
    new Request("https://x/api/push", { method, body: body === undefined ? undefined : JSON.stringify(body) });

  it("GET returns public key", async () => {
    expect(await (await handlePush(req("GET"), deps())).json()).toEqual({ publicKey: "PUB" });
  });

  it("POST stores a valid subscription, rejects others", async () => {
    const d = deps();
    expect((await handlePush(req("POST", { subscription: sub(apple) }), d)).status).toBe(201);
    expect(d.writeSubs).toHaveBeenCalledWith([sub(apple)]);
    expect((await handlePush(req("POST", { subscription: sub("https://evil.example") }), d)).status).toBe(400);
    expect((await handlePush(new Request("https://x", { method: "POST", body: "{" }), d)).status).toBe(400);
  });

  it("DELETE removes; unknown endpoint writes nothing", async () => {
    const d = deps();
    d.readSubs.mockResolvedValue([sub(apple)]);
    await handlePush(req("DELETE", { endpoint: apple }), d);
    expect(d.writeSubs).toHaveBeenCalledWith([]);
    const d2 = deps();
    await handlePush(req("DELETE", { endpoint: apple }), d2);
    expect(d2.writeSubs).not.toHaveBeenCalled();
  });
});
