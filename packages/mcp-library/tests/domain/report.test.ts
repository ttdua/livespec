import { describe, expect, test } from "bun:test";
import { sanitizeReport } from "../../src/domain/report.ts";

describe("sanitizeReport", () => {
  test("keeps valid names and lists dropped ones", () => {
    const { report, dropped } = sanitizeReport({
      servers: [
        { name: "notes", tools: ["a", "+b"] },
        { name: "x,y", tools: ["c"] },
      ],
      tools: ["ok", "*", ""],
    });
    expect(report).toEqual({ servers: [{ name: "notes", tools: ["a"] }], tools: ["ok"] });
    expect(dropped).toEqual(["x,y", "+b", "*", ""]);
  });
});
