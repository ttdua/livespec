import { describe, expect, test } from "bun:test";
import {
  createRequestsInFlight,
  firstLoadVersion,
  isLastRead,
} from "../../../apps/web/src/lib/features/dialogs/domain.ts";

const fresh = { ready: false, failed: false, inFlight: false };
const cached = { ...fresh, ready: true };
const earlier = { ...fresh, inFlight: true };
const joined = { ...earlier, startedAt: "6" };
const failed = { ...fresh, failed: true };

describe("data without a version of its own", () => {
  test("a request this mount starts is read at the item's version", () => {
    expect(firstLoadVersion(fresh, "7")).toBe("7");
  });
  test("a cached copy has no known version", () => {
    expect(firstLoadVersion(cached, "7")).toBeUndefined();
  });
  test("a request of another mount still in flight is read at the version it started at", () => {
    expect(firstLoadVersion(joined, "7")).toBe("6");
  });
  test("a request of an earlier mount still in flight, started at no known version, has none", () => {
    expect(firstLoadVersion(earlier, "7")).toBeUndefined();
  });
  test("a first load that failed has none", () => {
    expect(firstLoadVersion(failed, "7")).toBeUndefined();
  });
});

describe("the detail of a row that is final when it is expanded", () => {
  test("a request this mount starts is its last read", () => {
    expect(isLastRead(fresh, true)).toBe(true);
  });
  test("a cached copy is not", () => {
    expect(isLastRead(cached, true)).toBe(false);
  });
  test("the answer to a request from before it turned final is not", () => {
    expect(isLastRead(earlier, true)).toBe(false);
  });
  test("nor is one that started at a known version", () => {
    expect(isLastRead(joined, true)).toBe(false);
  });
  test("a first load that failed is not", () => {
    expect(isLastRead(failed, true)).toBe(false);
  });
  test("nothing is the last read of a row that is not final", () => {
    for (const query of [fresh, cached, earlier, failed]) {
      expect(isLastRead(query, false)).toBe(false);
    }
  });
});

describe("requests in flight", () => {
  test("a request is known until it is answered", async () => {
    const requests = createRequestsInFlight();
    const call = Promise.withResolvers<void>();
    expect(requests.has("a")).toBe(false);
    const settled = requests.track("a", call.promise);
    expect([requests.has("a"), requests.has("b")]).toEqual([true, false]);
    call.resolve();
    await settled;
    expect(requests.has("a")).toBe(false);
  });

  test("the version a request started at is known as long as the request", async () => {
    const requests = createRequestsInFlight();
    const call = Promise.withResolvers<void>();
    const settled = requests.track("a", call.promise, "3");
    expect(requests.startedAt("a")).toBe("3");
    call.resolve();
    await settled;
    expect(requests.startedAt("a")).toBeUndefined();
  });

  test("a failed request is forgotten as well", async () => {
    const requests = createRequestsInFlight();
    await requests.track("a", Promise.reject(new Error("offline")));
    expect(requests.has("a")).toBe(false);
  });
});
