import { describe, expect, test } from "bun:test";
import { INPUT_CLASSES } from "@livespec/inputs";

describe("@livespec/inputs entries", () => {
  test("root entry exports the input classes", () => {
    expect([...INPUT_CLASSES]).toEqual(["answer", "instruction", "signal", "notice"]);
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/inputs/testing")).toBeDefined();
  });
});
