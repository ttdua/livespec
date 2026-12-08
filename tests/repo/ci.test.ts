import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT } from "./helpers";

type Step = { uses?: string; run?: string; with?: Record<string, string> };
type Workflow = {
  on: { pull_request?: unknown; push?: { branches?: string[] } };
  jobs: { check: { steps: Step[] } };
};

const workflow = Bun.YAML.parse(
  await Bun.file(resolve(ROOT, ".github/workflows/ci.yml")).text(),
) as Workflow;

test("ci runs on pull requests and pushes to main", () => {
  expect(workflow.on.pull_request).toBeDefined();
  expect(workflow.on.push?.branches).toEqual(["main"]);
});

test("ci installs from the frozen lockfile and runs check", () => {
  const runs = workflow.jobs.check.steps.map((step) => step.run ?? "");
  const install = runs.indexOf("bun install --frozen-lockfile");
  const check = runs.indexOf("bun run check");
  expect(install).toBeGreaterThanOrEqual(0);
  expect(check).toBeGreaterThan(install);
});

test("ci uses the Bun version from package.json", () => {
  const setup = workflow.jobs.check.steps.find((step) => step.uses === "oven-sh/setup-bun@v2");
  expect(setup?.with?.["bun-version-file"]).toBe("package.json");
});

test("ci runs e2e after check", () => {
  const runs = workflow.jobs.check.steps.map((step) => step.run ?? "");
  const check = runs.indexOf("bun run check");
  const install = runs.indexOf("bunx playwright install --with-deps chromium");
  const e2e = runs.indexOf("bun run test:e2e");
  expect(install).toBeGreaterThan(check);
  expect(e2e).toBeGreaterThan(install);
});
