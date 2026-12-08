import { describe, expect, test } from "bun:test";
import { stackFromUrl, stackToUrl } from "../../../apps/web/src/lib/features/dialogs/domain.ts";

const a = { kind: "fixture", id: "a" };
const b = { kind: "fixture", id: "b" };

describe("stack url", () => {
  test("reads d params bottom to top", () => {
    const url = new URL("http://x/p?d=fixture:a&d=fixture:b");
    expect(stackFromUrl(url)).toEqual([a, b]);
  });

  test("malformed entries are dropped", () => {
    const url = new URL("http://x/p?d=fixture:a&d=bad&d=fixture:b&q=1");
    expect(stackFromUrl(url)).toEqual([a, b]);
  });

  test("stackToUrl keeps path and other params and replaces every d", () => {
    const url = new URL("http://x/p/q?d=fixture:old&q=1&d=fixture:older");
    const next = stackToUrl(url, [a, b]);
    expect(next.pathname).toBe("/p/q");
    expect(next.searchParams.get("q")).toBe("1");
    expect(next.searchParams.getAll("d")).toEqual(["fixture:a", "fixture:b"]);
    expect(url.searchParams.getAll("d")).toEqual(["fixture:old", "fixture:older"]);
  });

  test("empty stack removes d", () => {
    expect(stackToUrl(new URL("http://x/p?d=fixture:a&q=1"), []).search).toBe("?q=1");
  });

  test("ids with separators round-trip", () => {
    const ref = { kind: "file", id: "src/a b.ts:12" };
    const url = stackToUrl(new URL("http://x/p"), [ref]);
    expect(stackFromUrl(new URL(url.href))).toEqual([ref]);
  });
});
