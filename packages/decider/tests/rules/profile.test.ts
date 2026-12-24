import { describe, expect, test } from "bun:test";
import type { CapabilityTag, Scored, TagNeed } from "@livespec/contracts";
import { inferUnitTags, workProfile } from "../../src/rules/profile.ts";

const core = (tag: Scored): TagNeed => ({ tag, weight: "core" });
const useful = (tag: Scored): TagNeed => ({ tag, weight: "useful" });

const INFERENCE_ROWS: [string, readonly CapabilityTag[]][] = [
  ["web/Button.tsx", ["frontend"]],
  ["styles/app.scss", ["frontend"]],
  ["schema.sql", ["data"]],
  ["db/migrations/002_add.ts", ["data"]],
  ["Dockerfile", ["infrastructure"]],
  [".github/workflows/ci.yml", ["infrastructure"]],
  ["scripts/release.sh", ["infrastructure"]],
  ["src/domain/order.ts", []],
];

describe("inferUnitTags", () => {
  test.each(INFERENCE_ROWS)("%s → %j", (file, expected) => {
    expect(inferUnitTags([file])).toEqual(expected);
  });

  test("a file can add several tags", () => {
    expect(inferUnitTags(["db/migrations/seed.sh"])).toEqual(["data", "infrastructure"]);
  });

  test("distinct tags in first-appearance order", () => {
    expect(inferUnitTags(["a.svelte", "b.css"])).toEqual(["frontend"]);
    expect(inferUnitTags(["x.sql", "a.svelte", "b.sh"])).toEqual([
      "data",
      "frontend",
      "infrastructure",
    ]);
  });
});

describe("workProfile", () => {
  test.each([
    [
      "shaping without sources",
      { kind: "shaping" } as const,
      [
        core("investigation"),
        core("specification"),
        core("verification"),
        core("writing"),
        useful("long-context"),
      ],
    ],
    ["scout", { kind: "scout" } as const, [core("investigation"), useful("speed")]],
    ["verifier", { kind: "verifier" } as const, [core("verification")]],
    ["reviewer without persona", { kind: "reviewer" } as const, [core("code-review")]],
  ])("%s", (_name, work, expected) => {
    expect(workProfile(work)).toEqual(expected);
  });

  test("Implementer profile from the unit", () => {
    expect(
      workProfile({
        kind: "implementer",
        difficulty: "medium",
        tags: ["backend"],
        files: ["src/app.svelte", "db/migrations/001.sql"],
        fixRound: 1,
      }),
    ).toEqual([core("backend"), core("frontend"), core("data"), core("testing")]);
  });

  test("Retry adds debugging", () => {
    expect(
      workProfile({
        kind: "implementer",
        difficulty: "medium",
        tags: ["backend"],
        files: ["src/app.ts"],
        fixRound: 2,
      }),
    ).toEqual([core("backend"), core("testing"), core("debugging")]);
  });

  test("main session of a UI change", () => {
    expect(workProfile({ kind: "main", phase: "build", areas: ["frontend"], ui: true })).toEqual([
      core("specification"),
      core("planning"),
      core("writing"),
      core("investigation"),
      core("frontend"),
      useful("long-context"),
      useful("ui-design"),
    ]);
  });

  test("security reviewer", () => {
    expect(workProfile({ kind: "reviewer", persona: "security" })).toEqual([
      core("code-review"),
      core("security-review"),
    ]);
  });

  test("UI reviewer", () => {
    expect(workProfile({ kind: "reviewer", persona: "ui" })).toEqual([
      core("code-review"),
      core("ui-design"),
    ]);
  });

  test("Performance reviewer", () => {
    expect(workProfile({ kind: "reviewer", persona: "performance" })).toEqual([
      core("code-review"),
    ]);
  });

  test("duplicate tag keeps the highest weight", () => {
    expect(workProfile({ kind: "shaping", sourceTags: ["investigation", "data"] })).toEqual([
      core("investigation"),
      core("specification"),
      core("verification"),
      core("writing"),
      useful("long-context"),
      useful("data"),
    ]);
  });
});
