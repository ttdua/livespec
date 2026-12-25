import { describe, expect, test } from "bun:test";
import type { CheckRun } from "@livespec/contracts";
import { markRequired, type RequiredName } from "../../src/rest/required-checks.ts";

const exact = (name: string): RequiredName => ({ name, matches: (check) => check === name });
const run: CheckRun = { name: "build", state: "success", url: "https://ci.test/1" };

describe("markRequired", () => {
  test("marks a matching check and keeps its other fields", () => {
    expect(markRequired([run, { name: "lint", state: "failure" }], [exact("build")])).toEqual([
      { ...run, required: true },
      { name: "lint", state: "failure" },
    ]);
  });

  test("appends a name without a match once as pending and required", () => {
    expect(markRequired([run], [exact("e2e")])).toEqual([
      run,
      { name: "e2e", state: "pending", required: true },
    ]);
  });

  test("appends a name required twice once", () => {
    expect(markRequired([], [exact("e2e"), exact("e2e")])).toEqual([
      { name: "e2e", state: "pending", required: true },
    ]);
  });

  test("marks both a run and a status with the same name", () => {
    const status: CheckRun = { name: "build", state: "failure" };
    expect(markRequired([run, status], [exact("build")])).toEqual([
      { ...run, required: true },
      { ...status, required: true },
    ]);
  });
});
