import { describe, expect, test } from "bun:test";
import { repoFiles } from "./helpers.ts";

describe("repoFiles", () => {
  test("returns the sorted paths matching the patterns", async () => {
    expect(await repoFiles(["packages/sample/src/*.ts"])).toEqual(["packages/sample/src/index.ts"]);
  });

  test("rejects when one pattern matches nothing", async () => {
    await expect(
      repoFiles(["packages/sample/src/*.ts", "packages/sample/none/*.ts"]),
    ).rejects.toThrow("no file matches packages/sample/none/*.ts");
  });

  test("a pattern matching only node_modules fails", async () => {
    await expect(repoFiles(["node_modules/valibot/*.json"])).rejects.toThrow(
      "no file matches node_modules/valibot/*.json",
    );
  });

  test("a dead folder inside a brace pattern fails when it is its own pattern", async () => {
    await expect(repoFiles(["packages/sample/none/**/*.ts"])).rejects.toThrow("no file matches");
  });

  test("a brace pattern counts as one pattern", async () => {
    expect(await repoFiles(["packages/sample/{src,tests}/**/*.ts"])).toEqual([
      "packages/sample/src/index.ts",
      "packages/sample/tests/index.test.ts",
    ]);
  });
});
