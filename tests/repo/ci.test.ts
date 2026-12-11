import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./helpers";

type Step = {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, string>;
};
type Job = {
  needs?: string | string[];
  if?: string;
  steps?: Step[];
  "timeout-minutes"?: number;
};
type Workflow = {
  on: {
    pull_request?: unknown;
    push?: { branches?: string[]; tags?: string[] };
    workflow_dispatch?: unknown;
  };
  concurrency?: { group: string; "cancel-in-progress": boolean };
  permissions?: Record<string, string>;
  jobs: Record<string, Job>;
};
type CompositeAction = { runs: { using: string; steps: Step[] } };

const WORKFLOWS = resolve(ROOT, ".github/workflows");
const load = async (path: string) => {
  const text = await Bun.file(resolve(ROOT, path)).text();
  return { text, doc: Bun.YAML.parse(text) as never };
};
const ci = await load(".github/workflows/ci.yml");
const e2e = await load(".github/workflows/e2e.yml");
const release = await load(".github/workflows/pi-acp-release.yml");
const browser = await load(".github/actions/chrome-headless-shell/action.yml");
const setupBun = await load(".github/actions/setup-bun/action.yml");
const ciDoc = ci.doc as Workflow;
const e2eDoc = e2e.doc as Workflow;
const releaseDoc = release.doc as Workflow;
const browserDoc = browser.doc as CompositeAction;
const setupBunDoc = setupBun.doc as CompositeAction;

const SETUP = "./.github/actions/setup-bun";
const BROWSER = "./.github/actions/chrome-headless-shell";
const runs = (job: Job) => (job.steps ?? []).map((step) => step.run ?? "");
const uses = (job: Job) => (job.steps ?? []).map((step) => step.uses ?? "");
const needs = (job: Job) => [job.needs ?? []].flat();

test("workflow set is ci, e2e and pi-acp-release", () => {
  expect(readdirSync(WORKFLOWS).sort()).toEqual(["ci.yml", "e2e.yml", "pi-acp-release.yml"]);
});

test("ci runs on pull requests only, with cancelling concurrency and read-only permissions", () => {
  expect(ciDoc.on.pull_request).toBeDefined();
  expect(ciDoc.on.push).toBeUndefined();
  expect(ciDoc.concurrency?.["cancel-in-progress"]).toBe(true);
  expect(ciDoc.concurrency?.group).toContain("head_ref");
  expect(ciDoc.permissions?.contents).toBe("read");
});

test("ci gates are independent parallel jobs", () => {
  for (const name of ["lint", "unit", "build", "rust"]) {
    const job = ciDoc.jobs[name] as Job;
    expect(job).toBeDefined();
    expect(needs(job)).toEqual(["changes"]);
    expect(job["timeout-minutes"]).toBeGreaterThan(0);
  }
  expect(runs(ciDoc.jobs.lint as Job)).toEqual(
    expect.arrayContaining(["bun run typecheck", "bun run lint", "bun run format:check"]),
  );
  expect(runs(ciDoc.jobs.unit as Job)).toContain("bun run test");
  expect(runs(ciDoc.jobs.build as Job)).toContain("bun run build");
});

test("ci never runs e2e or journeys", () => {
  expect(ci.text).not.toContain("test:e2e");
  expect(ci.text).not.toContain("test:journeys");
  expect(ci.text).not.toContain(BROWSER);
});

test("ci-ok needs every other job and fails on failure or cancel", () => {
  const ok = ciDoc.jobs["ci-ok"] as Job;
  const others = Object.keys(ciDoc.jobs).filter((name) => name !== "ci-ok");
  expect(needs(ok).sort()).toEqual(others.sort());
  expect(ok.if).toBe("always()");
  expect(runs(ok).join("\n")).toMatch(/failure.*cancelled|cancelled.*failure/);
});

test("rust job runs fmt, clippy and tests", () => {
  const all = runs(ciDoc.jobs.rust as Job).join("\n");
  expect(all).toContain("cargo fmt --all -- --check");
  expect(all).toContain("cargo clippy --workspace --all-targets -- -D warnings");
  expect(all).toContain("cargo test --workspace");
});

test("e2e runs on main and manual dispatch, never on pull requests", () => {
  expect(e2eDoc.on.push?.branches).toEqual(["main"]);
  expect(e2eDoc.on.workflow_dispatch).toBeDefined();
  expect(e2eDoc.on.pull_request).toBeUndefined();
  expect(e2eDoc.concurrency?.["cancel-in-progress"]).toBe(false);
});

test("e2e runs playwright and journeys replay in parallel and reports e2e-ok", () => {
  const playwright = e2eDoc.jobs.playwright as Job;
  const journeys = e2eDoc.jobs.journeys as Job;
  expect(runs(playwright)).toContain("bun run test:e2e");
  expect(runs(journeys)).toContain("bun run test:journeys:replay");
  for (const job of [playwright, journeys]) {
    expect(needs(job)).toEqual([]);
    expect(uses(job)).toContain(BROWSER);
  }
  const ok = e2eDoc.jobs["e2e-ok"] as Job;
  expect(needs(ok).sort()).toEqual(["journeys", "playwright"]);
  expect(ok.if).toBe("always()");
});

test("journeys failure artifacts upload both report and results only on failure", () => {
  const journeys = e2eDoc.jobs.journeys as Job;
  const uploads = (journeys.steps ?? []).filter((step) =>
    step.uses?.startsWith("actions/upload-artifact@"),
  );
  expect(uploads.length).toBe(1);
  expect(uploads[0]?.if).toBe("failure()");
  expect(uploads[0]?.with?.path).toContain(".e2e/report.json");
  expect(uploads[0]?.with?.path).toContain(".e2e/results");
});

test("setup-bun action pins Bun from package.json and installs the frozen lockfile", () => {
  expect(setupBunDoc.runs.using).toBe("composite");
  expect(setupBun.text).toContain("bun-version-file: package.json");
  expect(runs({ steps: setupBunDoc.runs.steps })).toContain("bun install --frozen-lockfile");
});

test("every bun job uses the shared setup action instead of inline setup", () => {
  for (const job of [...Object.values(ciDoc.jobs), ...Object.values(e2eDoc.jobs)]) {
    expect(runs(job)).not.toContain("bun install --frozen-lockfile");
    expect(uses(job).some((u) => u.startsWith("oven-sh/setup-bun"))).toBe(false);
  }
  for (const name of ["lint", "unit", "build"]) {
    expect(uses(ciDoc.jobs[name] as Job)).toContain(SETUP);
  }
});

test("all third-party actions are pinned to a full commit SHA", () => {
  const all = [ci.text, e2e.text, release.text, browser.text, setupBun.text].join("\n");
  const refs = [...all.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)].map((m) => m[1] as string);
  expect(refs.length).toBeGreaterThan(0);
  for (const ref of refs) {
    if (ref.startsWith("./")) continue;
    expect(ref).toMatch(/@[0-9a-f]{40}$/);
  }
});

test("release preflight requires a green e2e-ok on the tagged commit before building", () => {
  const preflight = releaseDoc.jobs.preflight as Job;
  expect(preflight).toBeDefined();
  expect(runs(preflight).join("\n")).toContain("e2e-ok");
  expect(needs(releaseDoc.jobs.build as Job)).toContain("preflight");
});

test("browser action verifies a sha256 before unzip, checks libs and exports the path", () => {
  expect(browserDoc.runs.using).toBe("composite");
  const all = browserDoc.runs.steps.map((step) => step.run ?? "");
  const verify = all.findIndex((run) => run.includes("sha256sum -c"));
  const unzip = all.findIndex((run) => run.includes("unzip"));
  expect(verify).toBeGreaterThanOrEqual(0);
  expect(unzip).toBeGreaterThan(verify);
  expect(browser.text).toMatch(/\b[0-9a-f]{64}\b/);
  expect(browser.text).toContain("chrome-for-testing-public/159.0.8154.59/linux64/");
  expect(browser.text).toContain('ldd "$bin" | grep "not found"');
  expect(browser.text).toContain("CHROME_HEADLESS_SHELL_PATH");
  expect(browser.text).toContain("$GITHUB_ENV");
});

test("ci never references model credentials", () => {
  for (const text of [ci.text, e2e.text, browser.text, setupBun.text]) {
    expect(text).not.toContain("E2E_MODEL_");
  }
});
