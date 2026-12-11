import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT } from "./helpers";

type Step = {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, string>;
};
type Job = { steps: Step[] };
type Workflow = {
  on: { pull_request?: unknown; push?: { branches?: string[] } };
  jobs: Record<string, Job>;
};
type CompositeAction = { runs: { using: string; steps: Step[] } };

const workflowText = await Bun.file(resolve(ROOT, ".github/workflows/ci.yml")).text();
const actionText = await Bun.file(
  resolve(ROOT, ".github/actions/chrome-headless-shell/action.yml"),
).text();
const workflow = Bun.YAML.parse(workflowText) as Workflow;
const action = Bun.YAML.parse(actionText) as CompositeAction;
const BROWSER_ACTION = "./.github/actions/chrome-headless-shell";

const check = workflow.jobs.check as Job;
const journeys = workflow.jobs.journeys as Job;
const runs = (job: Job) => job.steps.map((step) => step.run ?? "");
const indexOfUses = (job: Job, uses: string) => job.steps.findIndex((step) => step.uses === uses);
const indexOfRun = (job: Job, run: string) => runs(job).indexOf(run);

test("ci runs on pull requests and pushes to main", () => {
  expect(workflow.on.pull_request).toBeDefined();
  expect(workflow.on.push?.branches).toEqual(["main"]);
});

test("ci installs from the frozen lockfile and runs check", () => {
  const install = indexOfRun(check, "bun install --frozen-lockfile");
  expect(install).toBeGreaterThanOrEqual(0);
  expect(indexOfRun(check, "bun run check")).toBeGreaterThan(install);
});

test("ci uses the Bun version from package.json in every job", () => {
  for (const job of [check, journeys]) {
    const setup = job.steps.find((step) => step.uses === "oven-sh/setup-bun@v2");
    expect(setup?.with?.["bun-version-file"]).toBe("package.json");
  }
});

test("ci runs e2e after check with the shared browser setup", () => {
  const checkStep = indexOfRun(check, "bun run check");
  const browser = indexOfUses(check, BROWSER_ACTION);
  expect(browser).toBeGreaterThan(checkStep);
  expect(indexOfRun(check, "bun run test:e2e")).toBeGreaterThan(browser);
});

test("check job does not install Playwright browsers", () => {
  expect(runs(check).some((run) => run.includes("playwright install"))).toBe(false);
});

test("journeys job replays journeys after install and browser setup", () => {
  const install = indexOfRun(journeys, "bun install --frozen-lockfile");
  const browser = indexOfUses(journeys, BROWSER_ACTION);
  const replay = indexOfRun(journeys, "bun run test:journeys:replay");
  expect(install).toBeGreaterThanOrEqual(0);
  expect(browser).toBeGreaterThan(install);
  expect(replay).toBeGreaterThan(browser);
});

test("browser action verifies a sha256 before unzip, checks libs and exports the path", () => {
  expect(action.runs.using).toBe("composite");
  const all = action.runs.steps.map((step) => step.run ?? "");
  const verify = all.findIndex((run) => run.includes("sha256sum -c"));
  const unzip = all.findIndex((run) => run.includes("unzip"));
  expect(verify).toBeGreaterThanOrEqual(0);
  expect(unzip).toBeGreaterThan(verify);
  expect(actionText).toMatch(/\b[0-9a-f]{64}\b/);
  expect(actionText).toContain("chrome-for-testing-public/159.0.8154.59/linux64/");
  expect(actionText).toContain('ldd "$bin" | grep "not found"');
  expect(actionText).toContain("CHROME_HEADLESS_SHELL_PATH");
  expect(actionText).toContain("$GITHUB_ENV");
});

test("journeys failure artifacts upload both report and results only on failure", () => {
  const uploads = journeys.steps.filter((step) =>
    step.uses?.startsWith("actions/upload-artifact@"),
  );
  expect(uploads.length).toBe(1);
  const [upload] = uploads;
  expect(upload?.if).toBe("failure()");
  expect(upload?.with?.path).toContain(".e2e/report.json");
  expect(upload?.with?.path).toContain(".e2e/results");
});

test("ci never references model credentials", () => {
  expect(workflowText).not.toContain("E2E_MODEL_");
  expect(actionText).not.toContain("E2E_MODEL_");
});
