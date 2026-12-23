import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { isRecord } from "@livespec/contracts";
import { ROOT, readJson, packageJson, repoFiles } from "./helpers";
import { journeyApp } from "../../e2e/app.ts";
import { checkJourneys, collectScenarios, loadScenarios, parseScenarios } from "./journeys-check";

const PINNED = {
  e2e: "0.26.1",
  "@e2e-dev/web": "0.17.2",
  ai: "7.1.4",
  "@ai-sdk/openai-compatible": "3.0.104",
};

test("e2e Army dependencies are exact-pinned dev dependencies", async () => {
  const pkg = await readJson("package.json", packageJson);
  for (const [name, version] of Object.entries(PINNED)) {
    expect({ name, version: pkg.devDependencies?.[name] }).toEqual({ name, version });
  }
});

test("playwright is not added as a dependency", async () => {
  const pkg = await readJson("package.json", packageJson);
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  expect(deps.playwright).toBeUndefined();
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

/** Runs the commands of the internal task `e2e:data` in `cwd`, stopping at the first failure. */
async function runDataTask(cwd: string): Promise<{ exitCode: number; stderr: string }> {
  const { cmds } = await loadTask("e2e:data");
  if (!Array.isArray(cmds) || cmds.length === 0) {
    throw new Error("Taskfile.yml: e2e:data has no commands");
  }
  const { exitCode, stderr } = await Bun.$`sh -ec ${cmds.join("\n")}`.cwd(cwd).quiet().nothrow();
  return { exitCode, stderr: stderr.toString() };
}

test("the journey data dir is created when missing", async () => {
  const root = await mkdtemp(join(tmpdir(), "journeys-data-"));
  try {
    expect(await runDataTask(root)).toEqual({ exitCode: 0, stderr: "" });
    expect(await readdir(join(root, ".e2e/data"))).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the journey data dir is emptied of read-only materialised skills", async () => {
  const root = await mkdtemp(join(tmpdir(), "journeys-data-"));
  const version = join(root, ".e2e/data/skills/v/h1");
  try {
    await mkdir(version, { recursive: true });
    await writeFile(join(version, "SKILL.md"), "skill");
    await chmod(join(version, "SKILL.md"), 0o444);
    await chmod(version, 0o555);

    expect(await runDataTask(root)).toEqual({ exitCode: 0, stderr: "" });
    expect(await readdir(join(root, ".e2e/data"))).toEqual([]);
  } finally {
    await Bun.$`chmod -R u+w ${root}`.quiet().nothrow();
    await rm(root, { recursive: true, force: true });
  }
});

test("journey tasks create the data dir before running e2e", async () => {
  const dataDir = "{{.ROOT_DIR}}/.e2e/data";
  for (const name of ["e2e:journeys:replay", "e2e:journeys:record"]) {
    const { cmds, env } = await loadTask(name);
    expect({ name, first: Array.isArray(cmds) ? cmds[0] : undefined }).toEqual({
      name,
      first: { task: "e2e:data" },
    });
    expect({ name, dir: isRecord(env) ? env.LIVESPEC_DATA_DIR : undefined }).toEqual({
      name,
      dir: dataDir,
    });
  }
  expect((await loadTask("e2e:journeys:replay")).env).toEqual({
    CI: "1",
    LIVESPEC_DATA_DIR: dataDir,
  });
  expect((await loadTask("e2e:journeys:record")).env).toEqual({ LIVESPEC_DATA_DIR: dataDir });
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

test("journeys ask for a free port and never reuse a running server", () => {
  expect(new URL(journeyApp.url).port).toBe("0");
  expect(journeyApp.command.args).toEqual([
    "run",
    "--cwd",
    "apps/web",
    "dev",
    "--host",
    "127.0.0.1",
    "--port",
    "{port}",
    "--strictPort",
  ]);
  expect("reuseExisting" in journeyApp.command).toBe(false);
});

// Mirrors e2e Army's `appIdentity` (JCS digest of identity and environment); a pinned e2e bump
// that changes the recipe fails here, before CI replays go stale.
test("the pinned identity keys every committed cache entry", async () => {
  expect(journeyApp.environment).toBe("test");
  const digest = createHash("sha256")
    .update(JSON.stringify({ environment: journeyApp.environment, identity: journeyApp.identity }))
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
