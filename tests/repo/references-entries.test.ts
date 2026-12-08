import { describe, expect, test } from "bun:test";
import { kindOf } from "@livespec/references";

describe("@livespec/references entries", () => {
  test("root entry is importable", () => {
    expect(kindOf("req")).toBe("requirement");
  });
  test("server entry is importable", async () => {
    expect(await import("@livespec/references/server")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/references/testing")).toBeDefined();
  });
});
