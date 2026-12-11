import { describe, expect, test } from "bun:test";

describe("@livespec/decider-system-one entries", () => {
  test("root entry is importable", async () => {
    expect(await import("@livespec/decider-system-one")).toBeDefined();
  });
  test("server entry is importable", async () => {
    expect(await import("@livespec/decider-system-one/server")).toBeDefined();
  });
  test("fakes entry is importable", async () => {
    expect(await import("@livespec/decider-system-one/fakes")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/decider-system-one/testing")).toBeDefined();
  });
});
