import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as v from "valibot";
import { isRecord } from "@livespec/contracts";
import { ROOT, readJson, packageJson, repoFiles, workspaceManifests } from "./helpers";
import { appIdentity, appOptions } from "../../e2e/app.ts";
import { PENDING } from "../../e2e/pending";
import {
  checkJourneys,
  collectScenarios,
  loadScenarios,
  parseScenarios,
  placeholderTexts,
} from "./journeys-check";
import { importsPlaywrightTest, playwrightDependencies } from "./playwright-check";

const PINNED = {
  e2e: "0.27.0-beta.0",
  "@e2e-dev/web": "0.18.0-beta.0",
  ai: "7.1.4",
  "@ai-sdk/openai-compatible": "3.0.104",
};

test("e2e Army dependencies are exact-pinned dev dependencies", async () => {
  const pkg = await readJson("package.json", packageJson);
  for (const [name, version] of Object.entries(PINNED)) {
    expect({ name, version: pkg.devDependencies?.[name] }).toEqual({ name, version });
  }
});

test("no manifest declares Playwright", async () => {
  const declared = playwrightDependencies(await workspaceManifests());
  expect(declared).toEqual([]);
});

test.each(["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"])(
  "a Playwright package in %s is reported",
  (field) => {
    const json = v.parse(packageJson, { [field]: { "@playwright/test": "1.0.0", other: "1.0.0" } });
    expect(playwrightDependencies([{ path: "p/package.json", json }])).toEqual([
      "p/package.json: @playwright/test",
    ]);
  },
);

// Interpolated, so that the repository scan below does not match these sources.
const RUNNER = "@playwright/test";

test.each([
  `import { test } from "${RUNNER}";`,
  `import type { Reporter } from '${RUNNER}/reporter';`,
  `await import("${RUNNER}/reporter");`,
  `require("${RUNNER}/package.json");`,
])("an import of the Playwright runner is found: %s", (source) => {
  expect(importsPlaywrightTest(source)).toBe(true);
});

test("a package that only starts with the runner's name is not the runner", () => {
  expect(importsPlaywrightTest(`import x from "${RUNNER}-utils";`)).toBe(false);
});

test("there is no Playwright config", async () => {
  expect(await Bun.file(resolve(ROOT, "playwright.config.ts")).exists()).toBe(false);
});

// Bundled agent skills are not repository code; none of these folders holds them.
test("no repository code imports @playwright/test", async () => {
  const files = await repoFiles([
    "apps/**/*.ts",
    "packages/*/src/**/*.ts",
    "packages/*/tests/**/*.ts",
    "scripts/**/*.ts",
    "tests/**/*.ts",
    "e2e/**/*.ts",
  ]);
  const hits: string[] = [];
  for (const file of files) {
    if (importsPlaywrightTest(await Bun.file(resolve(ROOT, file)).text())) hits.push(file);
  }
  expect(hits).toEqual([]);
});

async function loadTask(name: string): Promise<Record<string, unknown>> {
  const taskfile: unknown = Bun.YAML.parse(await Bun.file(resolve(ROOT, "Taskfile.yml")).text());
  const tasks = isRecord(taskfile) && isRecord(taskfile.tasks) ? taskfile.tasks : {};
  const found = tasks[name];
  if (!isRecord(found)) {
    throw new Error(`Taskfile.yml: missing task ${name}`);
  }
  return found;
}

/** Runs the commands of the internal task `e2e:run-dir` for `group` in `cwd`, stopping at the first failure. */
async function runDirTask(
  cwd: string,
  group: string,
): Promise<{ exitCode: number; stderr: string }> {
  const { cmds } = await loadTask("e2e:run-dir");
  if (!Array.isArray(cmds) || cmds.length === 0) {
    throw new Error("Taskfile.yml: e2e:run-dir has no commands");
  }
  const script = cmds.join("\n").replaceAll("{{.GROUP}}", group);
  const { exitCode, stderr } = await Bun.$`sh -ec ${script}`.cwd(cwd).quiet().nothrow();
  return { exitCode, stderr: stderr.toString() };
}

/** Runs `use` in a temporary root whose name has a space, then removes it, read-only files included. */
async function inTempRoot(use: (root: string) => Promise<void>): Promise<void> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "journeys run-")));
  try {
    await use(root);
  } finally {
    await Bun.$`chmod -R u+w ${root}`.quiet().nothrow();
    await rm(root, { recursive: true, force: true });
  }
}

test("the run directory gets an empty data and tmp dir", async () => {
  await inTempRoot(async (root) => {
    expect(await runDirTask(root, "journeys")).toEqual({ exitCode: 0, stderr: "" });
    expect(await readdir(join(root, ".e2e/run/journeys/data"))).toEqual([]);
    expect(await readdir(join(root, ".e2e/run/journeys/tmp"))).toEqual([]);
  });
});

test("the run directory is emptied of read-only materialised skills", async () => {
  await inTempRoot(async (root) => {
    const version = join(root, ".e2e/run/journeys/data/skills/v/h1");
    await mkdir(version, { recursive: true });
    await writeFile(join(version, "SKILL.md"), "skill");
    await chmod(join(version, "SKILL.md"), 0o444);
    await chmod(version, 0o555);

    expect(await runDirTask(root, "journeys")).toEqual({ exitCode: 0, stderr: "" });
    expect(await readdir(join(root, ".e2e/run/journeys/data"))).toEqual([]);
    expect(await readdir(join(root, ".e2e/run/journeys/tmp"))).toEqual([]);
  });
});

async function writeExecutable(path: string, script: string): Promise<void> {
  await writeFile(path, `#!/bin/sh\n${script}\n`);
  await chmod(path, 0o755);
}

/**
 * Runs a journey task on a copy of the Taskfile in `root`, with a `bunx` that only prints what it
 * gets. Never run it on the repository: the task deletes the data of a run in progress.
 */
async function runStubbed(root: string, task: string, env: Record<string, string>) {
  await copyFile(resolve(ROOT, "Taskfile.yml"), join(root, "Taskfile.yml"));
  await mkdir(join(root, "node_modules/.bin"), { recursive: true });
  await mkdir(join(root, "stubs"), { recursive: true });
  await writeExecutable(join(root, "node_modules/.bin/e2e"), "exit 0");
  // Stale leftovers of a previous run, read-only where a real run leaves them.
  const stale = join(root, ".e2e/run/journeys/data/skills/v/h1");
  await mkdir(stale, { recursive: true });
  await writeFile(join(stale, "SKILL.md"), "skill");
  await chmod(join(stale, "SKILL.md"), 0o444);
  await chmod(stale, 0o555);
  await mkdir(join(root, ".e2e/run/journeys/tmp"), { recursive: true });
  await writeFile(join(root, ".e2e/run/journeys/tmp/leftover"), "x");
  await mkdir(join(root, ".task/tmp"), { recursive: true });
  await writeFile(join(root, ".task/tmp/compile-cache"), "x");
  // The stub records whether each run dir is empty when the runner starts.
  await writeExecutable(
    join(root, "stubs/bunx"),
    [
      'for d in data tmp; do if [ -d ".e2e/run/journeys/$d" ] && [ -z "$(ls -A ".e2e/run/journeys/$d")" ]; then echo "EMPTY_$d=1"; else echo "EMPTY_$d=0"; fi; done',
      'printf "TMPDIR=%s\\nCI=%s\\nARGS=%s\\n" "$TMPDIR" "${CI:-}" "$*"',
    ].join("\n"),
  );
  // The web build of the technical tasks; it only prints where it would put temporary files.
  await writeExecutable(
    join(root, "stubs/bun"),
    'if [ -d "$TMPDIR" ]; then printf "BUILD_TMPDIR=%s\\nBUILD_TMP_ENTRIES=%s\\n" "$TMPDIR" "$(ls -A "$TMPDIR" | wc -l | tr -d " ")"; fi',
  );
  const proc = Bun.spawn(["task", task, "--", "one.journey.ts"], {
    cwd: root,
    env: { ...process.env, ...env, PWD: root, PATH: `${join(root, "stubs")}:${process.env.PATH}` },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  const printed = (name: string): string | undefined =>
    new RegExp(`(?<![A-Z_])${name}=(.*)$`, "m").exec(stdout)?.[1];
  return { code, stderr, printed };
}

test("journey replay is strict and keeps temporary files in the run dir, whatever the shell exports", async () => {
  await inTempRoot(async (root) => {
    const run = await runStubbed(root, "e2e:journeys:replay", { TMPDIR: "/elsewhere", CI: "0" });
    expect({ code: run.code, stderr: run.stderr }).toMatchObject({ code: 0 });
    expect(run.printed("TMPDIR")).toBe(join(root, ".e2e/run/journeys/tmp"));
    expect(run.printed("CI")).toBe("1");
    expect(run.printed("ARGS")).toContain("--target journeys");
    expect(run.printed("ARGS")).toContain("--output .e2e/journeys");
    expect(run.printed("ARGS")).toContain("one.journey.ts");
    expect(run.printed("EMPTY_data")).toBe("1");
    expect(run.printed("EMPTY_tmp")).toBe("1");
    expect(await readdir(join(root, ".e2e/run/journeys/data"))).toEqual([]);
    expect(await readdir(join(root, ".e2e/run/journeys/tmp"))).toEqual([]);
  });
});

test("journey recording is not made strict by an exported STRICT", async () => {
  await inTempRoot(async (root) => {
    const run = await runStubbed(root, "e2e:journeys:record", { STRICT: "1", CI: "" });
    expect({ code: run.code, stderr: run.stderr }).toMatchObject({ code: 0 });
    expect(run.printed("CI")).toBe("");
    expect(run.printed("TMPDIR")).toBe(join(root, ".e2e/run/journeys/tmp"));
    expect(run.printed("EMPTY_data")).toBe("1");
    expect(run.printed("EMPTY_tmp")).toBe("1");
    expect(await readdir(join(root, ".e2e/run/journeys/data"))).toEqual([]);
    expect(await readdir(join(root, ".e2e/run/journeys/tmp"))).toEqual([]);
  });
});

// Vite runs on Node, which caches compiled code in the temp folder.
test("the technical tasks build the web app with temporary files inside the worktree", async () => {
  await inTempRoot(async (root) => {
    const run = await runStubbed(root, "e2e:technical:replay", { TMPDIR: "/elsewhere" });
    expect({ code: run.code, stderr: run.stderr }).toMatchObject({ code: 0 });
    expect(run.printed("BUILD_TMPDIR")).toBe(join(root, ".task/tmp"));
    expect(run.printed("BUILD_TMP_ENTRIES")).toBe("0");
    expect(run.printed("TMPDIR")).toBe(join(root, ".e2e/run/technical/tmp"));
  });
});

const JOURNEYS = resolve(ROOT, "tests/journeys");
const FIXTURES = resolve(ROOT, "tests/repo/fixtures/journeys");
const scenarios = await collectScenarios(ROOT);
const living = await loadScenarios(resolve(ROOT, "openspec/specs"));

test("living specs share no requirement / scenario pair", () => {
  expect(living.problems).toEqual([]);
});

test("living specs of ui-connections-projects are read too", () => {
  expect(scenarios.has("Project list / Projects are listed")).toBe(true);
});

test("loader reports a pair shared by two specs", async () => {
  const found = await loadScenarios(resolve(ROOT, "tests/repo/fixtures/specs/dup"));
  expect(found.problems.some((p) => p.includes("Shared / Same"))).toBe(true);
});

test("loader accepts specs with distinct pairs", async () => {
  const found = await loadScenarios(resolve(ROOT, "tests/repo/fixtures/specs/ok"));
  expect(found.problems).toEqual([]);
  expect(found.scenarios.size).toBe(2);
});

test("living spec yields requirement / scenario pairs", () => {
  expect(parseScenarios("### Requirement: R\n#### Scenario: S\n")).toEqual(new Set(["R / S"]));
  expect(scenarios.has("Project navigation / Switching views")).toBe(true);
});

test("journeys name living scenarios once, use no agent.assert, and seed only via fixtures", async () => {
  // Fails when the scanned folders move, so the check cannot pass on no journeys.
  await repoFiles(["tests/journeys/**/*.ts", "openspec/specs/*/spec.md"]);
  expect(await checkJourneys(JOURNEYS, scenarios)).toEqual([]);
});

test("checker accepts a well-formed journey", async () => {
  expect(await checkJourneys(resolve(FIXTURES, "good"), scenarios)).toEqual([]);
});

test("checker rejects an unknown scenario title", async () => {
  const found = await checkJourneys(resolve(FIXTURES, "bad-title"), scenarios);
  expect(found.some((p) => p.includes("unknown scenario"))).toBe(true);
});

test("checker rejects a scenario covered twice", async () => {
  const found = await checkJourneys(resolve(FIXTURES, "bad-dup"), scenarios);
  expect(found.some((p) => p.includes("duplicate"))).toBe(true);
});

test("checker rejects an optional-chained judged agent call", async () => {
  await inTempRoot(async (dir) => {
    await writeFile(join(dir, "a.journey.ts"), `await agent?.assert("saved");\n`);
    expect(await checkJourneys(dir, scenarios)).toEqual([
      "a.journey.ts: uses agent.assert/waitFor/extract",
    ]);
  });
});

test("checker rejects agent.assert/waitFor/extract", async () => {
  const found = await checkJourneys(resolve(FIXTURES, "bad-agent"), scenarios);
  expect(found.some((p) => p.includes("agent.assert"))).toBe(true);
});

test("collectScenarios reads living specs and active change deltas, not the archive", async () => {
  const found = await collectScenarios(resolve(ROOT, "tests/repo/fixtures/spec-sources"));
  expect([...found].toSorted()).toEqual([
    "Alpha / Living scenario",
    "Beta / Added scenario",
    "Gamma / Modified scenario",
  ]);
});

test("checker accepts a seed helper calling seedUsage", async () => {
  expect(await checkJourneys(resolve(FIXTURES, "good-seed-usage"), scenarios)).toEqual([]);
});

test("checker accepts a seed helper calling seedSettings", async () => {
  expect(await checkJourneys(resolve(FIXTURES, "good-seed-settings"), scenarios)).toEqual([]);
});

test("checker rejects seed helpers calling other fixture functions", async () => {
  const found = await checkJourneys(resolve(FIXTURES, "bad-seed"), scenarios);
  expect(found).toContain("support/seed.ts: references fixture function bumpFixture");
});

test("the CI browser runs with --no-sandbox, the local one keeps its sandbox", async () => {
  const config = await Bun.file(resolve(ROOT, "e2e.config.ts")).text();
  expect(config).toContain('chromeHeadless({ args: isCI() ? ["--no-sandbox"] : [] })');
});

test("checker accepts a seed helper calling seedWaitingRequest", async () => {
  expect(await checkJourneys(resolve(FIXTURES, "good-seed-waiting"), scenarios)).toEqual([]);
});

test("Chat is seeded through the fixture: the checker accepts a seed helper calling seedChat", async () => {
  expect(await checkJourneys(resolve(FIXTURES, "good-seed-chat"), scenarios)).toEqual([]);
});

test("Timelines are seeded through the fixture: the checker accepts a seed helper calling seedTimeline", async () => {
  expect(await checkJourneys(resolve(FIXTURES, "good-seed-timeline"), scenarios)).toEqual([]);
});

test("Pools are seeded through the fixture: the checker accepts a seed helper calling seedPools", async () => {
  expect(await checkJourneys(resolve(FIXTURES, "good-seed-pools"), scenarios)).toEqual([]);
});

test("the journey app service takes the picked port and keeps its data in the run dir", () => {
  const options = appOptions("journeys");
  expect("port" in options).toBe(false);
  expect("reuseExisting" in options).toBe(false);
  expect(options.autoStart).toBe(false);
  expect(options.args({ port: 5123 })).toEqual([
    "run",
    "--cwd",
    "apps/web",
    "dev",
    "--host",
    "127.0.0.1",
    "--port",
    "5123",
    "--strictPort",
    "--bypass-lock",
  ]);
  expect(options.env.LIVESPEC_DATA_DIR).toBe(resolve(ROOT, ".e2e/run/journeys/data"));
  expect(options.log).toBe(".e2e/run/journeys/app.log");
});

// Vite's per-project lock would refuse the second group's dev server.
test.each(["journeys", "technical"] as const)(
  "the %s dev server keeps its own port and runs beside the other group's",
  (group) => {
    const args = appOptions(group).args({ port: 5123 });
    expect(args.join(" ")).toContain("--port 5123 --strictPort");
    expect(args).toContain("--bypass-lock");
  },
);

test("each target runs its own files against its own app service, started only for it", async () => {
  // In a child: outside CI the config reads the model from the shell, which this test must not need.
  const print = `
    const { default: config } = await import("./e2e.config.ts");
    console.log(JSON.stringify({
      targets: config.targets.map((t) => ({ name: t.name, tests: t.tests, identity: t.identity, environment: t.environment, service: t.engine.service })),
      services: Object.fromEntries(Object.entries(config.services).map(([name, s]) => [name, s.autoStart])),
    }));
  `;
  const child = await Bun.$`${process.execPath} -e ${print}`
    .cwd(ROOT)
    .env({ ...process.env, CI: "1" })
    .quiet();
  expect(JSON.parse(child.stdout.toString())).toEqual({
    targets: [
      {
        name: "journeys",
        tests: "tests/journeys/**/*.journey.ts",
        ...appIdentity,
        service: "journeysApp",
      },
      {
        name: "technical",
        tests: "tests/e2e/**/*.check.ts",
        ...appIdentity,
        service: "technicalApp",
      },
    ],
    services: { journeysApp: false, technicalApp: false },
  });
});

// Mirrors e2e Army's `appIdentity` (JCS digest of identity and environment); a pinned e2e bump
// that changes the recipe fails here, before CI replays go stale.
test("the pinned identity keys every committed cache entry", async () => {
  expect(appIdentity.environment).toBe("test");
  const digest = createHash("sha256")
    .update(
      JSON.stringify({ environment: appIdentity.environment, identity: appIdentity.identity }),
    )
    .digest("hex");
  const files = [...new Bun.Glob("*.json").scanSync({ cwd: resolve(ROOT, ".e2e/cache") })];
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const entry = await Bun.file(resolve(ROOT, ".e2e/cache", file)).json();
    expect({ file, appIdentity: entry.payload.keyedBy.appIdentity }).toEqual({
      file,
      appIdentity: digest,
    });
  }
});

test("placeholderTexts reads whole markup texts that end in an ellipsis", () => {
  const source = [
    `<script lang="ts">const label = "Saving…";</script>`,
    `<p class="a">Loading usage…</p>`,
    `<span>Loading filters…</span`,
    `>`,
    `<span>…</span><p>Done</p><button>{busy ? "Checking…" : "Check"}</button>`,
  ].join("\n");
  expect(placeholderTexts(source)).toEqual(["Loading usage…", "Loading filters…", "…"]);
});

// The chat shows this one for as long as older pages exist, so openPage cannot wait for it to go.
const LASTING_PLACEHOLDER = "Loading older messages…";

test("openPage waits for every page load placeholder of the app", async () => {
  const files = await repoFiles(["apps/web/src/**/*.svelte"]);
  const texts = (
    await Promise.all(
      files.map(async (f) => placeholderTexts(await Bun.file(resolve(ROOT, f)).text())),
    )
  ).flat();
  expect(texts).toContain(LASTING_PLACEHOLDER);
  expect(texts).toContain("Loading…");
  const unmatched = [...new Set(texts)].filter((text) => !PENDING.test(text));
  expect(unmatched).toEqual([LASTING_PLACEHOLDER]);
});

test("Requests are seeded through the fixture: the checker accepts a seed helper calling seedRequest", async () => {
  expect(await checkJourneys(resolve(FIXTURES, "good-seed-request"), scenarios)).toEqual([]);
});

test("the checker refuses a seed helper calling driveRequest", async () => {
  expect(await checkJourneys(resolve(FIXTURES, "bad-seed-drive"), scenarios)).toEqual([
    "support/seed.ts: references fixture function driveRequest",
  ]);
});
