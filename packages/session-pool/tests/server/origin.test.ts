import { describe, expect, test } from "bun:test";
import { createMcpOrigin } from "../../src/server/origin.ts";

describe("McpOrigin", () => {
  test("set takes effect once", () => {
    const origin = createMcpOrigin();
    expect(origin.get()).toBeUndefined();
    origin.set("http://a");
    origin.set("http://b");
    expect(origin.get()).toBe("http://a");
  });

  test("onSet runs when the origin is set, or at once when it is", () => {
    const origin = createMcpOrigin();
    const seen: string[] = [];
    origin.onSet((o) => seen.push(`early ${o}`));
    origin.set("http://a");
    origin.onSet((o) => seen.push(`late ${o}`));
    expect(seen).toEqual(["early http://a", "late http://a"]);
  });
});
