import { afterAll, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { isRecord } from "@livespec/contracts";
import {
  cleanupTemp,
  gitSync,
  isolatedGitEnv,
  makeTemp,
  withoutGitEnv,
} from "../../packages/repo-git/tests/support/temp.ts";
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
  "runs-on"?: string;
  permissions?: Record<string, string>;
  needs?: string | string[];
  if?: string;
  steps?: Step[];
  "timeout-minutes"?: number;
  strategy?: { "fail-fast"?: boolean; matrix?: Record<string, unknown> };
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
const ci = await load(".github/workflows/ci.yml");
const e2e = await load(".github/workflows/e2e.yml");
const release = await load(".github/workflows/pi-acp-release.yml");
const browser = await load(".github/actions/chrome-headless-shell/action.yml");
const setupNono = await load(".github/actions/setup-nono/action.yml");
const setupBun = await load(".github/actions/setup-bun/action.yml");
const setupTask = await load(".github/actions/setup-task/action.yml");
const ciDoc = workflow(ci);
const e2eDoc = workflow(e2e);
const releaseDoc = workflow(release);
const browserDoc = composite(browser);
const setupNonoDoc = composite(setupNono);
const setupBunDoc = composite(setupBun);
const setupTaskDoc = composite(setupTask);

const SETUP = "./.github/actions/setup-bun";
const TASK = "./.github/actions/setup-task";
const BROWSER = "./.github/actions/chrome-headless-shell";
const NONO = "./.github/actions/setup-nono";
const runs = (job: Job) => (job.steps ?? []).map((step) => step.run ?? "");
const uses = (job: Job) => (job.steps ?? []).map((step) => step.uses ?? "");
const needs = (job: Job) => [job.needs ?? []].flat();

/** Runs a workflow step's script the way a runner does, from the repository root. */
function runStep(script: string, env: Record<string, string>): number | null {
  return Bun.spawnSync(["bash", "-eo", "pipefail", "-c", script], {
    cwd: ROOT,
    env: { ...withoutGitEnv(process.env), ...env },
    stdout: "ignore",
    stderr: "ignore",
  }).exitCode;
}
const stepRunning = (job: Job, text: string): Step => {
  const step = job.steps?.find((s) => s.run?.includes(text));
  if (step?.run === undefined) throw new Error(`no step runs ${text}`);
  return step;
};

test("Workflow shape", () => {
  expect(readdirSync(WORKFLOWS).toSorted()).toEqual(["ci.yml", "e2e.yml", "pi-acp-release.yml"]);
  expect(Object.keys(ciDoc.on)).toEqual(["pull_request"]);
  for (const doc of [e2eDoc, releaseDoc]) expect(doc.on.pull_request).toBeUndefined();
  expect(ciDoc.concurrency).toEqual({
    group: "ci-${{ github.event.pull_request.number }}",
    "cancel-in-progress": true,
  });

  const macos = jobOf(ciDoc, "test-macos");
  expect(macos["runs-on"]).toBe("macos-latest");
  const order = [
    uses(macos).findIndex((u) => u.startsWith("actions/checkout@")),
    uses(macos).indexOf(SETUP),
    uses(macos).indexOf(TASK),
    uses(macos).indexOf(NONO),
    runs(macos).indexOf("task test:macos"),
  ];
  expect(order).toEqual([0, 1, 2, 3, 4]);

  const ok = jobOf(ciDoc, "ci-ok");
  const others = Object.keys(ciDoc.jobs).filter((name) => name !== "ci-ok");
  expect(needs(ok).toSorted()).toEqual(others.toSorted());
  expect(ok.if).toBe("always()");
  // No formatting, lint, OS-neutral tests or builds on pull requests.
  const commands = Object.values(ciDoc.jobs).flatMap((job) =>
    [
      ...runs(job)
        .join("\n")
        .matchAll(/\btask (?:--output \S+ )?(\S+)/g),
    ].map((m) => m[1]),
  );
  expect(commands.toSorted((x, y) => String(x).localeCompare(String(y)))).toEqual([
    "ci:macos-paths",
    "test:macos",
  ]);
});

test("Unrelated change skips the macOS job", () => {
  const changes = jobOf(ciDoc, "changes");
  const macos = jobOf(ciDoc, "test-macos");
  expect(needs(macos)).toEqual(["changes"]);
  expect(macos.if).toBe("needs.changes.outputs.macos == 'true'");
  const step = stepRunning(changes, "ci:macos-paths");
  expect(changes.outputs?.macos).toBe("${{ steps.paths.outputs.macos }}");
  expect(step.env).toEqual({
    BASE_SHA: "${{ github.event.pull_request.base.sha }}",
    HEAD_SHA: "${{ github.event.pull_request.head.sha }}",
  });
  const checkout = changes.steps?.find((s) => s.uses?.startsWith("actions/checkout@"));
  expect(checkout?.with?.["fetch-depth"]).toBe(0);
  expect(uses(changes)).toContain(TASK);

  // What the step writes must be exactly the output line, without the Taskfile's output prefix.
  const output = join(makeTemp("ci-output-"), "output");
  writeFileSync(output, "");
  const env = { BASE_SHA: "HEAD", HEAD_SHA: "HEAD", GITHUB_OUTPUT: output };
  expect(runStep(step.run ?? "", env)).toBe(0);
  expect(readFileSync(output, "utf8")).toBe("macos=false\n");

  // A skipped job does not fail `ci-ok`.
  const [ok] = jobOf(ciDoc, "ci-ok").steps ?? [];
  expect(ok?.env).toEqual({ RESULTS: "${{ toJSON(needs.*.result) }}" });
  for (const [results, code] of [
    [["success", "success"], 0],
    [["success", "skipped"], 0],
    [["failure", "skipped"], 1],
    [["success", "cancelled"], 1],
    // GitHub reports this when no runner picks the job up.
    [["success", "abandoned"], 1],
    [["success", ""], 1],
  ] as const) {
    const found = runStep(ok?.run ?? "", { RESULTS: JSON.stringify(results, null, 2) });
    expect({ results, code: found }).toEqual({ results, code });
  }
});

/** A repository with one commit; `change` commits on top of it and asks the script about that. */
function pathsRepo() {
  const dir = makeTemp("macos-paths-");
  const env = isolatedGitEnv(dir);
  const git = (...args: string[]) => gitSync(dir, env, ...args).trim();
  const commit = (path: string) => {
    mkdirSync(join(dir, dirname(path)), { recursive: true });
    writeFileSync(join(dir, path), `${path}\n`);
    git("add", "-A");
    git("commit", "-q", "-m", "change");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "--initial-branch=main");
  const ask = (base: string, head: string) => {
    const proc = Bun.spawnSync([resolve(ROOT, "scripts/macos-paths.sh"), base, head], {
      cwd: dir,
      env: { ...withoutGitEnv(process.env), ...env },
      stderr: "ignore",
    });
    return { code: proc.exitCode, out: proc.stdout.toString() };
  };
  const base = commit("seed.txt");
  const change = (path: string) => {
    git("checkout", "-q", "--detach", base);
    return ask(base, commit(path));
  };
  return { git, commit, ask, base, change };
}

afterAll(cleanupTemp);

test("Sandbox change runs the macOS job", () => {
  const repo = pathsRepo();
  for (const path of [
    "packages/session-pool/x",
    "packages/session-pool/é",
    "packages/repo-git/x",
    "packages/contracts/src/ports/agent-session/x",
    "tests/os/x",
    ".github/x",
    "Taskfile.yml",
    "bun.lock",
    "package.json",
    "scripts/macos-paths.sh",
    "scripts/without-git-env.sh",
  ]) {
    expect({ path, ...repo.change(path) }).toEqual({ path, code: 0, out: "macos=true\n" });
  }
  for (const path of [
    "README.md",
    "packages/contracts/src/x",
    "docs/packages/session-pool/x",
    "apps/web/Taskfile.yml",
    "Taskfile.yml.md",
    "apps/web/package.json",
    "scripts/design/x",
  ]) {
    expect({ path, ...repo.change(path) }).toEqual({ path, code: 0, out: "macos=false\n" });
  }
});

test("the path filter looks at the pull request's own changes, moves out included", () => {
  const repo = pathsRepo();
  const start = repo.commit("packages/session-pool/moved");
  repo.git("mv", "packages/session-pool/moved", "moved");
  repo.git("commit", "-q", "-m", "move");
  expect(repo.ask(start, repo.git("rev-parse", "HEAD")).out).toBe("macos=true\n");
  // The base branch moved on in a locked path; the pull request only touched the README.
  repo.git("checkout", "-q", "--detach", repo.base);
  const head = repo.commit("README.md");
  repo.git("checkout", "-q", "main");
  expect(repo.ask(repo.commit("packages/session-pool/y"), head).out).toBe("macos=false\n");
});

test("the path filter fails when it cannot compare", () => {
  const repo = pathsRepo();
  const { code, out } = repo.ask(repo.base, "0".repeat(40));
  expect(code).not.toBe(0);
  expect(out).toBe("");
});

test("e2e runs on main and manual dispatch, never on pull requests", () => {
  expect(e2eDoc.on.push?.branches).toEqual(["main"]);
  expect(e2eDoc.on.workflow_dispatch).toBeDefined();
  expect(e2eDoc.on.pull_request).toBeUndefined();
  expect(e2eDoc.concurrency?.["cancel-in-progress"]).toBe(false);
});

test("e2e runs technical and journeys replay in parallel and reports e2e-ok", () => {
  expect(Object.keys(e2eDoc.jobs).toSorted()).toEqual(["e2e-ok", "journeys", "technical"]);
  for (const name of ["technical", "journeys"]) expect(needs(jobOf(e2eDoc, name))).toEqual([]);
  const ok = jobOf(e2eDoc, "e2e-ok");
  expect(needs(ok).toSorted()).toEqual(["journeys", "technical"]);
  expect(ok.if).toBe("always()");
});

const SHARD = "${{ matrix.shard }}";
const SHARD_TOTAL = "${{ strategy.job-total }}";

test("the technical job runs every shard to its end and names each report", () => {
  const job = jobOf(e2eDoc, "technical");
  expect(job.strategy).toEqual({ "fail-fast": false, matrix: { shard: [1, 2] } });
  const upload = job.steps?.find((step) => step.uses?.startsWith("actions/upload-artifact@"));
  expect(upload?.with?.name).toBe(`technical-report-${SHARD}`);
});

test("e2e jobs call task through the shared setup-task action", () => {
  const expected = {
    technical: `task e2e:technical:replay -- --shard ${SHARD}/${SHARD_TOTAL}`,
    journeys: "task e2e:journeys:replay",
  };
  for (const [name, command] of Object.entries(expected)) {
    const job = jobOf(e2eDoc, name);
    const taskStep = runs(job).indexOf(command);
    expect(taskStep).toBeGreaterThanOrEqual(0);
    const order = [SETUP, TASK, BROWSER].map((action) => uses(job).indexOf(action));
    expect(order.every((index) => index >= 0 && index < taskStep)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  }
});

test("e2e.yml and ci.yml inline no command the Taskfile owns", () => {
  for (const job of [e2eDoc, ciDoc].flatMap((doc) => Object.values(doc.jobs))) {
    for (const run of runs(job)) expect(run).not.toMatch(/\b(bun run|bun test|bunx|cargo|go) /);
  }
});

test("every job sets timeout-minutes", () => {
  for (const doc of [ciDoc, e2eDoc, releaseDoc]) {
    for (const job of Object.values(doc.jobs)) {
      expect(job["timeout-minutes"]).toBeGreaterThan(0);
    }
  }
});

test("workflows default to read-only permissions", () => {
  expect(ciDoc.permissions).toEqual({ contents: "read" });
  for (const job of Object.values(ciDoc.jobs)) expect(job.permissions).toBeUndefined();
  expect(e2eDoc.permissions).toEqual({ contents: "read" });
  expect(releaseDoc.permissions).toEqual({ contents: "read" });
});

test("setup-task pins Task 3.55.0", () => {
  expect(setupTaskDoc.runs.using).toBe("composite");
  const step = setupTaskDoc.runs.steps.find((s) => s.uses?.startsWith("go-task/setup-task@"));
  expect(step?.uses).toMatch(/^go-task\/setup-task@[0-9a-f]{40}/);
  expect(step?.with?.version).toBe("3.55.0");
});

test.each(["technical", "journeys"])(
  "a failed %s job uploads its report folder, hidden files included",
  (group) => {
    const uploads = (jobOf(e2eDoc, group).steps ?? []).filter(
      (step) => step.uses?.startsWith("actions/upload-artifact@") === true,
    );
    expect(uploads.length).toBe(1);
    expect(uploads[0]?.if).toBe("failure()");
    expect(uploads[0]?.with?.path).toBe(`.e2e/${group}/`);
    expect(uploads[0]?.with?.["include-hidden-files"]).toBe(true);
  },
);

test("setup-bun action pins Bun from package.json and installs the frozen lockfile", () => {
  expect(setupBunDoc.runs.using).toBe("composite");
  expect(setupBun.text).toContain("bun-version-file: package.json");
  expect(runs({ steps: setupBunDoc.runs.steps })).toContain("bun install --frozen-lockfile");
});

test("every bun job uses the shared setup action instead of inline setup", () => {
  for (const job of [e2eDoc, ciDoc].flatMap((doc) => Object.values(doc.jobs))) {
    expect(runs(job)).not.toContain("bun install --frozen-lockfile");
    expect(uses(job).some((u) => u.startsWith("oven-sh/setup-bun"))).toBe(false);
  }
});

test("all third-party actions are pinned to a full commit SHA", async () => {
  const actions = readdirSync(resolve(ROOT, ".github/actions"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => load(`.github/actions/${entry.name}/action.yml`));
  const all = [
    ci.text,
    e2e.text,
    release.text,
    ...(await Promise.all(actions)).map((f) => f.text),
  ].join("\n");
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

test("setup-nono verifies the pinned release before unpacking it and puts it on PATH", () => {
  expect(setupNonoDoc.runs.using).toBe("composite");
  const script = setupNonoDoc.runs.steps.map((step) => step.run ?? "").join("\n");
  expect(script).toContain(
    "https://github.com/nolabs-ai/nono/releases/download/v0.84.0/nono-v0.84.0-aarch64-apple-darwin.tar.gz",
  );
  expect(script).toContain("curl -fsSL");
  const verify = script.indexOf("shasum -a 256 -c");
  expect(script).toContain("7979b3eeb3d3c13338e55ddeb05a2a9208cd637567c4bc16be28c377cdc5527a");
  expect(verify).toBeGreaterThanOrEqual(0);
  expect(script.indexOf("tar -x")).toBeGreaterThan(verify);
  expect(script).toContain("$GITHUB_PATH");
});

test("release archives pack the Go bridge", () => {
  for (const text of ["pi-acp-pig-bridge", "CGO_ENABLED=0", "-trimpath"]) {
    expect(release.text).toContain(text);
  }
});

test("workflows never reference model credentials", () => {
  for (const text of [ci.text, e2e.text, browser.text, setupBun.text]) {
    expect(text).not.toContain("E2E_MODEL_");
  }
});
