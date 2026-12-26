import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./helpers";

const SCRIPT = join(ROOT, "scripts/release-preflight.sh");
const FAKES = join(ROOT, "tests/repo/fixtures/release-preflight");

type CheckRun = { status: string; conclusion: string | null; completed_at: string | null };
type Options = {
  tag?: string;
  crateVersion?: string;
  onMain?: boolean;
  checkRuns?: CheckRun[];
  /** Variables set in the parent process, as a git hook would export them. */
  parentEnv?: Record<string, string>;
};
type Outcome = { code: number; stderr: string; output: string; ghLog: string };

const done = (completedAt: string, conclusion: string): CheckRun => ({
  status: "completed",
  conclusion,
  completed_at: completedAt,
});
const tempDirs: string[] = [];
afterAll(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});
const success: CheckRun[] = [done("2026-01-01T00:00:00Z", "success")];

/** Environment without any `GIT_*` key, so a hook's GIT_DIR never reaches the child. */
function scrubbedEnv(
  extra: Record<string, string>,
  parent: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(parent)) {
    if (value !== undefined && !key.startsWith("GIT_")) env[key] = value;
  }
  return { ...env, ...extra };
}

async function run(cmd: string[], cwd: string, env: Record<string, string>) {
  const child = Bun.spawn(cmd, { cwd, env, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, code };
}

async function git(dir: string, args: string[]) {
  const result = await run(
    [
      "git",
      "-c",
      "init.defaultBranch=main",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "tag.gpgsign=false",
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      ...args,
    ],
    dir,
    scrubbedEnv({}),
  );
  if (result.code !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

/** Shared repo: `main` and `origin/main` at the first commit, `side` one commit ahead of it. */
let repo: { dir: string; mainSha: string; sideSha: string };
beforeAll(async () => {
  const dir = await mkdtemp(join(tmpdir(), "preflight-"));
  tempDirs.push(dir);
  await git(dir, ["init"]);
  await git(dir, ["commit", "--allow-empty", "-m", "init"]);
  const mainSha = await git(dir, ["rev-parse", "HEAD"]);
  await git(dir, ["update-ref", "refs/remotes/origin/main", mainSha]);
  await git(dir, ["checkout", "-b", "side"]);
  await git(dir, ["commit", "--allow-empty", "-m", "side"]);
  repo = { dir, mainSha, sideSha: await git(dir, ["rev-parse", "HEAD"]) };
});

/** Runs the preflight on the shared repo; the fake `gh` and `cargo` on PATH answer from the options. */
async function preflight(options: Options): Promise<Outcome> {
  const { crateVersion = "0.2.0", onMain = true, checkRuns = success } = options;
  const { tag = `pi-acp-v${crateVersion}`, parentEnv = {} } = options;
  const work = await mkdtemp(join(tmpdir(), "preflight-run-"));
  tempDirs.push(work);
  const checkRunsFile = join(work, "check-runs.json");
  await writeFile(checkRunsFile, JSON.stringify({ check_runs: checkRuns }));
  const ghLogFile = join(work, "gh.log");
  const outputFile = join(work, "github-output");
  await writeFile(outputFile, "");
  const sha = onMain ? repo.mainSha : repo.sideSha;
  const result = await run(
    ["bash", SCRIPT, tag, sha],
    repo.dir,
    scrubbedEnv(
      {
        PATH: `${FAKES}:${process.env.PATH ?? ""}`,
        FAKE_CRATE_VERSION: crateVersion,
        FAKE_GH_CHECK_RUNS: checkRunsFile,
        FAKE_GH_LOG: ghLogFile,
        GITHUB_OUTPUT: outputFile,
        GITHUB_REPOSITORY: "owner/repo",
        GH_TOKEN: "t",
      },
      { ...process.env, ...parentEnv },
    ),
  );
  const ghLog = await readFile(ghLogFile, "utf8").catch(() => "");
  return {
    code: result.code,
    stderr: result.stderr,
    output: await readFile(outputFile, "utf8"),
    ghLog,
  };
}

test("accepts a verified stable tag", async () => {
  const outcome = await preflight({});
  expect(outcome.stderr).toBe("");
  expect(outcome.code).toBe(0);
  expect(outcome.output).toContain("prerelease=false");
  expect(outcome.ghLog).toContain("commits/");
  expect(outcome.ghLog).toContain("/check-runs");
  expect(outcome.ghLog).toContain("check_name=e2e-ok");
});

test("marks a suffixed tag as a pre-release", async () => {
  const outcome = await preflight({ crateVersion: "0.2.0-rc.1" });
  expect(outcome.code).toBe(0);
  expect(outcome.output).toContain("prerelease=true");
});

test("rejects a malformed tag", async () => {
  const outcome = await preflight({ tag: "v0.2.0" });
  expect(outcome.code).toBe(1);
  expect(outcome.stderr).toContain("preflight: tag-format failed");
});

test("rejects a commit not on main", async () => {
  const outcome = await preflight({ onMain: false });
  expect(outcome.code).toBe(1);
  expect(outcome.stderr).toContain("preflight: on-main failed");
});

test("rejects a tag that differs from the crate version", async () => {
  const outcome = await preflight({ tag: "pi-acp-v0.3.0" });
  expect(outcome.code).toBe(1);
  expect(outcome.stderr).toContain("preflight: crate-version failed");
});

test("rejects a missing, pending or failed e2e-ok", async () => {
  const unverified: CheckRun[][] = [
    [],
    [{ status: "in_progress", conclusion: null, completed_at: null }],
    [done("2026-01-01T00:00:00Z", "failure")],
    [done("2026-01-01T00:00:00Z", "success"), done("2026-01-02T00:00:00Z", "failure")],
  ];
  for (const checkRuns of unverified) {
    const outcome = await preflight({ checkRuns });
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain("preflight: e2e-ok failed");
  }
});

test("the fake cargo refuses arguments the script does not use", async () => {
  const env = scrubbedEnv({ FAKE_CRATE_VERSION: "0.2.0" });
  const { code, stderr } = await run([join(FAKES, "cargo"), "metadata"], ROOT, env);
  expect(code).toBe(64);
  expect(stderr).toContain("unexpected arguments: metadata");
});

test("ignores git variables inherited from a hook", async () => {
  const outcome = await preflight({ parentEnv: { GIT_DIR: "/nonexistent" } });
  expect(outcome.stderr).toBe("");
  expect(outcome.code).toBe(0);
  expect(scrubbedEnv({}, { GIT_DIR: "/nonexistent", KEEP: "1" })).toEqual({ KEEP: "1" });
});
