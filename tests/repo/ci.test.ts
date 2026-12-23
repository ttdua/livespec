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
  with?: Record<string, string | number | boolean>;
  "working-directory"?: string;
  env?: Record<string, string>;
};
type Job = {
  permissions?: Record<string, string>;
  needs?: string | string[];
  if?: string;
  steps?: Step[];
  "timeout-minutes"?: number;
  outputs?: Record<string, string>;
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
const e2e = await load(".github/workflows/e2e.yml");
const release = await load(".github/workflows/pi-acp-release.yml");
const browser = await load(".github/actions/chrome-headless-shell/action.yml");
const setupBun = await load(".github/actions/setup-bun/action.yml");
const setupTask = await load(".github/actions/setup-task/action.yml");
const e2eDoc = workflow(e2e);
const releaseDoc = workflow(release);
const browserDoc = composite(browser);
const setupBunDoc = composite(setupBun);
const setupTaskDoc = composite(setupTask);

const SETUP = "./.github/actions/setup-bun";
const TASK = "./.github/actions/setup-task";
const BROWSER = "./.github/actions/chrome-headless-shell";
const runs = (job: Job) => (job.steps ?? []).map((step) => step.run ?? "");
const uses = (job: Job) => (job.steps ?? []).map((step) => step.uses ?? "");
const needs = (job: Job) => [job.needs ?? []].flat();

test("workflow set is e2e and pi-acp-release", () => {
  expect(readdirSync(WORKFLOWS).toSorted()).toEqual(["e2e.yml", "pi-acp-release.yml"]);
});

test("no workflow runs on pull requests", () => {
  for (const doc of [e2eDoc, releaseDoc]) expect(doc.on.pull_request).toBeUndefined();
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
  for (const job of [playwright, journeys]) expect(needs(job)).toEqual([]);
  const ok = jobOf(e2eDoc, "e2e-ok");
  expect(needs(ok).toSorted()).toEqual(["journeys", "playwright"]);
  expect(ok.if).toBe("always()");
});

test("e2e jobs call task through the shared setup-task action", () => {
  const expected = { playwright: "task e2e:playwright", journeys: "task e2e:journeys:replay" };
  for (const [name, command] of Object.entries(expected)) {
    const job = jobOf(e2eDoc, name);
    const taskStep = runs(job).indexOf(command);
    expect(taskStep).toBeGreaterThanOrEqual(0);
    const order = [SETUP, TASK, BROWSER].map((action) => uses(job).indexOf(action));
    expect(order.every((index) => index >= 0 && index < taskStep)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  }
});

test("e2e.yml inlines no command the Taskfile owns", () => {
  for (const job of Object.values(e2eDoc.jobs)) {
    for (const run of runs(job)) expect(run).not.toMatch(/\b(bun run|bun test|bunx|cargo|go) /);
  }
});

test("every job sets timeout-minutes", () => {
  for (const doc of [e2eDoc, releaseDoc]) {
    for (const job of Object.values(doc.jobs)) {
      expect(job["timeout-minutes"]).toBeGreaterThan(0);
    }
  }
});

test("workflows default to read-only permissions", () => {
  expect(e2eDoc.permissions).toEqual({ contents: "read" });
  expect(releaseDoc.permissions).toEqual({ contents: "read" });
});

test("setup-task pins Task 3.55.0", () => {
  expect(setupTaskDoc.runs.using).toBe("composite");
  const step = setupTaskDoc.runs.steps.find((s) => s.uses?.startsWith("go-task/setup-task@"));
  expect(step?.uses).toMatch(/^go-task\/setup-task@[0-9a-f]{40}/);
  expect(step?.with?.version).toBe("3.55.0");
});

test("journeys failure artifacts upload the journey output folder only on failure", () => {
  const journeys = jobOf(e2eDoc, "journeys");
  const uploads = (journeys.steps ?? []).filter(
    (step) => step.uses?.startsWith("actions/upload-artifact@") === true,
  );
  expect(uploads.length).toBe(1);
  expect(uploads[0]?.if).toBe("failure()");
  expect(uploads[0]?.with?.path).toContain(".e2e/journeys/");
  expect(uploads[0]?.with?.["include-hidden-files"]).toBe(true);
});

test("setup-bun action pins Bun from package.json and installs the frozen lockfile", () => {
  expect(setupBunDoc.runs.using).toBe("composite");
  expect(setupBun.text).toContain("bun-version-file: package.json");
  expect(runs({ steps: setupBunDoc.runs.steps })).toContain("bun install --frozen-lockfile");
});

test("every bun job uses the shared setup action instead of inline setup", () => {
  for (const job of Object.values(e2eDoc.jobs)) {
    expect(runs(job)).not.toContain("bun install --frozen-lockfile");
    expect(uses(job).some((u) => u.startsWith("oven-sh/setup-bun"))).toBe(false);
  }
});

test("all third-party actions are pinned to a full commit SHA", async () => {
  const actions = readdirSync(resolve(ROOT, ".github/actions"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => load(`.github/actions/${entry.name}/action.yml`));
  const all = [e2e.text, release.text, ...(await Promise.all(actions)).map((f) => f.text)].join(
    "\n",
  );
  const refs = [...all.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)].map((m) => m[1] ?? "");
  expect(refs.length).toBeGreaterThan(0);
  for (const ref of refs) {
    if (ref.startsWith("./")) continue;
    expect(ref).toMatch(/@[0-9a-f]{40}$/);
  }
});

test("release is tag-only, serialized and preflighted", () => {
  expect(releaseDoc.on.push?.tags).toEqual(["pi-acp-v*"]);
  expect(releaseDoc.on.workflow_dispatch).toBeUndefined();
  expect(releaseDoc.on.pull_request).toBeUndefined();
  expect(releaseDoc.concurrency?.group).toBe("release-${{ github.ref }}");
  expect(releaseDoc.concurrency?.["cancel-in-progress"]).toBe(false);
  const preflight = jobOf(releaseDoc, "preflight");
  const build = jobOf(releaseDoc, "build");
  expect(needs(build)).toContain("preflight");
  const checkout = (preflight.steps ?? []).find((s) => s.uses?.startsWith("actions/checkout@"));
  expect(checkout?.with?.["fetch-depth"]).toBe(0);
  expect(runs(preflight).join("\n")).toContain("scripts/release-preflight.sh");
  expect(runs(build).join("\n")).not.toContain("cargo metadata");
  expect(preflight.permissions).toEqual({ contents: "read", checks: "read" });
});

test("release publishes through a draft after a draft-aware existence guard", () => {
  const job = jobOf(releaseDoc, "release");
  expect(needs(job).toSorted()).toEqual(["build", "preflight"]);
  expect(job.permissions).toEqual({ contents: "write" });
  expect(release.text).not.toContain("softprops/action-gh-release");
  const step = (job.steps ?? []).find((s) => s.run?.includes("gh release create"));
  if (step?.run === undefined) throw new Error("missing publish step");
  expect(step.env?.GH_TOKEN).toBe("${{ github.token }}");
  expect(step.env?.GH_REPO).toBe("${{ github.repository }}");
  const text = step.run;
  const guard = text.indexOf("gh release list");
  expect(guard).toBeGreaterThanOrEqual(0);
  expect(text).toContain("--json tagName");
  expect(guard).toBeLessThan(text.indexOf("gh release create"));
  expect(text).toMatch(/gh release create .*--draft .*--verify-tag/);
  expect(text).toContain("--prerelease");
  expect(step.env?.PRERELEASE).toBe("${{ needs.preflight.outputs.prerelease }}");
  expect(text.indexOf("gh release edit")).toBeGreaterThan(text.indexOf("gh release create"));
  expect(text).toContain("--draft=false");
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

test("workflows never reference model credentials", () => {
  for (const text of [e2e.text, browser.text, setupBun.text]) {
    expect(text).not.toContain("E2E_MODEL_");
  }
});
