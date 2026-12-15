import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { isRecord } from "@livespec/contracts";
import { ROOT } from "./helpers";

type Step = {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, string>;
  "working-directory"?: string;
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
const isWorkflow = (value: unknown): value is Workflow =>
  isRecord(value) && isRecord(value.on) && isRecord(value.jobs);
const isComposite = (value: unknown): value is CompositeAction =>
  isRecord(value) && isRecord(value.runs) && Array.isArray(value.runs.steps);
const load = async (path: string) => {
  const text = await Bun.file(resolve(ROOT, path)).text();
  return { text, doc: Bun.YAML.parse(text) };
};
function workflow(file: { doc: unknown }): Workflow {
  if (!isWorkflow(file.doc)) throw new Error("not a workflow document");
  return file.doc;
}
function composite(file: { doc: unknown }): CompositeAction {
  if (!isComposite(file.doc)) throw new Error("not a composite action document");
  return file.doc;
}
const jobOf = (doc: Workflow, name: string): Job => {
  const job = doc.jobs[name];
  if (job === undefined) throw new Error(`missing job ${name}`);
  return job;
};
const ci = await load(".github/workflows/ci.yml");
const e2e = await load(".github/workflows/e2e.yml");
const release = await load(".github/workflows/pi-acp-release.yml");
const browser = await load(".github/actions/chrome-headless-shell/action.yml");
const setupBun = await load(".github/actions/setup-bun/action.yml");
const ciDoc = workflow(ci);
const e2eDoc = workflow(e2e);
const releaseDoc = workflow(release);
const browserDoc = composite(browser);
const setupBunDoc = composite(setupBun);

const SETUP = "./.github/actions/setup-bun";
const BROWSER = "./.github/actions/chrome-headless-shell";
const runs = (job: Job) => (job.steps ?? []).map((step) => step.run ?? "");
const uses = (job: Job) => (job.steps ?? []).map((step) => step.uses ?? "");
const needs = (job: Job) => [job.needs ?? []].flat();

test("workflow set is ci, e2e and pi-acp-release", () => {
  expect(readdirSync(WORKFLOWS).toSorted()).toEqual(["ci.yml", "e2e.yml", "pi-acp-release.yml"]);
});

test("ci runs on pull requests only, with cancelling concurrency and read-only permissions", () => {
  expect(ciDoc.on.pull_request).toBeDefined();
  expect(ciDoc.on.push).toBeUndefined();
  expect(ciDoc.concurrency?.["cancel-in-progress"]).toBe(true);
  expect(ciDoc.concurrency?.group).toContain("head_ref");
  expect(ciDoc.permissions?.contents).toBe("read");
});

test("ci gates are independent parallel jobs", () => {
  for (const name of ["lint", "unit", "build", "rust", "go"]) {
    const job = jobOf(ciDoc, name);
    expect(job).toBeDefined();
    expect(needs(job)).toEqual(["changes"]);
    expect(job["timeout-minutes"]).toBeGreaterThan(0);
  }
  const lintRuns = runs(jobOf(ciDoc, "lint"));
  for (const command of ["bun run typecheck", "bun run lint", "bun run format:check"]) {
    expect(lintRuns).toContain(command);
  }
  expect(runs(jobOf(ciDoc, "unit"))).toContain("bun run test");
  expect(runs(jobOf(ciDoc, "build"))).toContain("bun run build");
});

test("go job runs gofmt, vet and tests", () => {
  const job = jobOf(ciDoc, "go");
  expect(needs(job)).toEqual(["changes"]);
  expect(job.steps?.find((step) => step.uses?.startsWith("actions/setup-go@"))?.with).toEqual(
    expect.objectContaining({ "go-version-file": "crates/pi-acp/pig-bridge/go.mod" }),
  );
  const goSteps = (job.steps ?? []).filter((step) => step.run !== undefined);
  for (const command of ["gofmt -l", "go vet ./...", "go test ./..."]) {
    const step = goSteps.find((s) => s.run?.includes(command));
    expect(step?.["working-directory"]).toBe("crates/pi-acp/pig-bridge");
  }
});

test("ci never runs e2e or journeys", () => {
  expect(ci.text).not.toContain("test:e2e");
  expect(ci.text).not.toContain("test:journeys");
  expect(ci.text).not.toContain(BROWSER);
});

test("ci-ok needs every other job and fails on failure or cancel", () => {
  const ok = jobOf(ciDoc, "ci-ok");
  const others = Object.keys(ciDoc.jobs).filter((name) => name !== "ci-ok");
  expect(needs(ok).toSorted()).toEqual(others.toSorted());
  expect(ok.if).toBe("always()");
  expect(runs(ok).join("\n")).toMatch(/failure.*cancelled|cancelled.*failure/);
});

test("rust job runs fmt, clippy and tests", () => {
  const all = runs(jobOf(ciDoc, "rust")).join("\n");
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
  const playwright = jobOf(e2eDoc, "playwright");
  const journeys = jobOf(e2eDoc, "journeys");
  expect(runs(playwright)).toContain("bun run test:e2e");
  expect(runs(journeys)).toContain("bun run test:journeys:replay");
  for (const job of [playwright, journeys]) {
    expect(needs(job)).toEqual([]);
    expect(uses(job)).toContain(BROWSER);
  }
  const ok = jobOf(e2eDoc, "e2e-ok");
  expect(needs(ok).toSorted()).toEqual(["journeys", "playwright"]);
  expect(ok.if).toBe("always()");
});

test("journeys failure artifacts upload both report and results only on failure", () => {
  const journeys = jobOf(e2eDoc, "journeys");
  const uploads = (journeys.steps ?? []).filter(
    (step) => step.uses?.startsWith("actions/upload-artifact@") === true,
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
    expect(uses(jobOf(ciDoc, name))).toContain(SETUP);
  }
});

test("all third-party actions are pinned to a full commit SHA", () => {
  const all = [ci.text, e2e.text, release.text, browser.text, setupBun.text].join("\n");
  const refs = [...all.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)].map((m) => m[1] ?? "");
  expect(refs.length).toBeGreaterThan(0);
  for (const ref of refs) {
    if (ref.startsWith("./")) continue;
    expect(ref).toMatch(/@[0-9a-f]{40}$/);
  }
});

test("release preflight requires a green e2e-ok on the tagged commit before building", () => {
  const preflight = jobOf(releaseDoc, "preflight");
  expect(preflight).toBeDefined();
  expect(runs(preflight).join("\n")).toContain("e2e-ok");
  expect(needs(jobOf(releaseDoc, "build"))).toContain("preflight");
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

test("release archives pack the Go bridge", () => {
  for (const text of ["pi-acp-pig-bridge", "CGO_ENABLED=0", "-trimpath"]) {
    expect(release.text).toContain(text);
  }
});

test("ci never references model credentials", () => {
  for (const text of [ci.text, e2e.text, browser.text, setupBun.text]) {
    expect(text).not.toContain("E2E_MODEL_");
  }
});
