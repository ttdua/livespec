import { afterAll, expect, test } from "bun:test";
import { cleanupTemp } from "../../../packages/repo-git/tests/support/temp.ts";
import { openProject } from "../../../scripts/lint/exceptions/project.ts";
import { readStrictLevel } from "../../../scripts/lint/exceptions/strict-level.ts";
import { temporaryProject } from "./support.ts";

afterAll(() => {
  cleanupTemp();
});

test("a malformed strict level is named in the error", async () => {
  const root = await temporaryProject({ "lint/strict-level.json": "{" });
  const project = openProject(root);
  expect(() => readStrictLevel(project)).toThrow("lint/strict-level.json: SyntaxError");
});
