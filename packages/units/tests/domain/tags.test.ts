import { describe, expect, test } from "bun:test";
import type { CapabilityTag } from "@livespec/contracts";
import { inferTags } from "../../src/domain/tags.ts";

const ROWS: [string, readonly CapabilityTag[]][] = [
  ["web/Button.tsx", ["frontend"]],
  ["styles/app.scss", ["frontend"]],
  ["schema.sql", ["data"]],
  ["db/migrations/002_add.ts", ["data"]],
  ["Dockerfile", ["infrastructure"]],
  [".github/workflows/ci.yml", ["infrastructure"]],
  ["scripts/release.sh", ["infrastructure"]],
  ["src/domain/order.ts", []],
];

describe("inferTags", () => {
  test.each(ROWS)("%s → %j", (file, expected) => {
    expect(inferTags([file])).toEqual(expected);
  });

  test("a file can add several tags", () => {
    expect(inferTags(["db/migrations/seed.sh"])).toEqual(["data", "infrastructure"]);
  });

  test("distinct tags in first-appearance order", () => {
    expect(inferTags(["a.svelte", "b.css"])).toEqual(["frontend"]);
    expect(inferTags(["x.sql", "a.svelte", "b.sh"])).toEqual([
      "data",
      "frontend",
      "infrastructure",
    ]);
  });
});
