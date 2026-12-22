import { afterAll, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./helpers";

const SCRIPT = join(ROOT, "scripts/release-preflight.sh");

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

async function writeFakeGh(bin: string, runs: CheckRun[]) {
  await mkdir(bin, { recursive: true });
  const payload = join(bin, "check-runs.json");
  await writeFile(payload, JSON.stringify({ check_runs: runs }));
  const fake = join(bin, "gh");
  await writeFile(
    fake,
    `#!/usr/bin/env bash\necho "$*" >> "${join(bin, "gh.log")}"\ncat "${payload}"\n`,
  );
  await chmod(fake, 0o755);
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

/** Temp repo with a minimal `pi-acp` crate, an `origin/main` ref and a fake `gh` on PATH. */
async function fixture(options: Options): Promise<Outcome> {
  const { crateVersion = "0.2.0", onMain = true, checkRuns = success } = options;
  const { tag = `pi-acp-v${crateVersion}`, parentEnv = {} } = options;
  const dir = await mkdtemp(join(tmpdir(), "preflight-"));
  tempDirs.push(dir);
  await mkdir(join(dir, "src"));
  await writeFile(
    join(dir, "Cargo.toml"),
    `[package]\nname = "pi-acp"\nversion = "${crateVersion}"\nedition = "2021"\n`,
  );
  await writeFile(join(dir, "src/lib.rs"), "");
  await git(dir, ["init"]);
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", "init"]);
  await git(dir, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
  if (!onMain) {
    await git(dir, ["checkout", "-b", "side"]);
    await git(dir, ["commit", "--allow-empty", "-m", "side"]);
  }
  const sha = await git(dir, ["rev-parse", "HEAD"]);
  const bin = join(dir, "bin");
  await writeFakeGh(bin, checkRuns);
  const outputFile = join(dir, "github-output");
  await writeFile(outputFile, "");
  const result = await run(
    ["bash", SCRIPT, tag, sha],
    dir,
    scrubbedEnv(
      {
        PATH: `${bin}:${process.env.PATH ?? ""}`,
        GITHUB_OUTPUT: outputFile,
        GITHUB_REPOSITORY: "owner/repo",
        GH_TOKEN: "t",
      },
      { ...process.env, ...parentEnv },
    ),
  );
  const ghLog = await readFile(join(bin, "gh.log"), "utf8").catch(() => "");
  return {
    code: result.code,
    stderr: result.stderr,
    output: await readFile(outputFile, "utf8"),
    ghLog,
  };
}

test("accepts a verified stable tag", async () => {
  const outcome = await fixture({});
  expect(outcome.stderr).toBe("");
  expect(outcome.code).toBe(0);
  expect(outcome.output).toContain("prerelease=false");
  expect(outcome.ghLog).toContain("commits/");
  expect(outcome.ghLog).toContain("/check-runs");
  expect(outcome.ghLog).toContain("check_name=e2e-ok");
});

test("marks a suffixed tag as a pre-release", async () => {
  const outcome = await fixture({ crateVersion: "0.2.0-rc.1" });
  expect(outcome.code).toBe(0);
  expect(outcome.output).toContain("prerelease=true");
});

test("rejects a malformed tag", async () => {
  const outcome = await fixture({ tag: "v0.2.0" });
  expect(outcome.code).toBe(1);
  expect(outcome.stderr).toContain("preflight: tag-format failed");
});

test("rejects a commit not on main", async () => {
  const outcome = await fixture({ onMain: false });
  expect(outcome.code).toBe(1);
  expect(outcome.stderr).toContain("preflight: on-main failed");
});

test("rejects a tag that differs from the crate version", async () => {
  const outcome = await fixture({ tag: "pi-acp-v0.3.0" });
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
    const outcome = await fixture({ checkRuns });
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain("preflight: e2e-ok failed");
  }
});

test("ignores git variables inherited from a hook", async () => {
  const outcome = await fixture({ parentEnv: { GIT_DIR: "/nonexistent" } });
  expect(outcome.stderr).toBe("");
  expect(outcome.code).toBe(0);
  expect(scrubbedEnv({}, { GIT_DIR: "/nonexistent", KEEP: "1" })).toEqual({ KEEP: "1" });
});
