import { afterEach, describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { file, must } from "../testing/files.ts";
import { materialiseSet } from "../../src/server/materialise-set.ts";
import { buildLibrary, type BuiltLibrary } from "./test-support.ts";

let built: BuiltLibrary | undefined;
afterEach(async () => {
  await built?.dispose();
  built = undefined;
});

describe("materialiseSet", () => {
  test("returns one folder per skill in order, holding its files", async () => {
    built = await buildLibrary();
    const pinned = [
      { name: "b", kind: "shared", version: 1, contentHash: "h-b", files: [file("SKILL.md", "B")] },
      { name: "a", kind: "shared", version: 1, contentHash: "h-a", files: [file("SKILL.md", "A")] },
    ] as const;
    const paths = await materialiseSet(built.deps, pinned);
    expect(paths.map((p) => p.name)).toEqual(["b", "a"]);
    expect(await readFile(join(must(paths[1]).path, "SKILL.md"), "utf8")).toBe("A");
  });
});
