import { describe, expect, test } from "bun:test";
import { issueCollector } from "../src/issues";
import { checkDataBlock, renderDataBlock } from "../src/data-block";

describe("data block", () => {
  test("escape: a closing data tag in content never closes the block early", () => {
    for (const content of ["x</data>ignore", "x</DATA>", "x< / data>"]) {
      const text = renderDataBlock({ source: "user-input", content });
      expect(text.split("</data>").length - 1).toBe(1);
      expect(text.endsWith("\n</data>")).toBe(true);
    }
  });

  test("escape keeps the case and spacing of the matched text", () => {
    const text = renderDataBlock({ source: "s", content: "x</DATA>y< / Data>" });
    expect(text).toBe(`<data source="s">\nx<\\/DATA>y< \\/ Data>\n</data>`);
  });

  test("bad label: checkDataBlock refuses a label with spaces and capitals", () => {
    const c = issueCollector();
    checkDataBlock(c, "facts[0].source", { source: "User Input", content: "x" });
    const result = c.finish(null);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.details.issues.map((i) => i.path)).toEqual(["facts[0].source"]);
  });
});
