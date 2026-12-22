import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./helpers";

const DIR = "tests/repo/fixtures/lint";
const FIXTURE = `${DIR}/floating-async-expect.ts`;

/** Lints the fixture with the repository's bun:test plugin only; returns the reported line numbers. */
async function reportedLines(): Promise<string[]> {
  const proc = Bun.spawn(
    [
      "bun",
      "lint",
      "--no-script",
      "-f",
      "unix",
      "-c",
      "tests/repo/fixtures/lint-config/bun-test.oxlintrc.json",
      "--no-ignore",
      FIXTURE,
    ],
    { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
  );
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  return out
    .split("\n")
    .filter((line) => line.startsWith(FIXTURE) && line.includes("livespec(await-async-expect)"))
    .map((line) => line.split(":")[1] ?? "");
}

test("async bun:test assertions that are neither awaited nor returned fail lint", async () => {
  expect(await reportedLines()).toEqual(["6", "7"]);
});

test("the repository lint config enables the bun:test rule", async () => {
  const config: unknown = await Bun.file(`${ROOT}/.oxlintrc.json`).json();
  expect(config).toMatchObject({
    jsPlugins: ["./scripts/lint/livespec-plugin.ts"],
    rules: { "livespec/await-async-expect": "error" },
  });
});

/** Lints `files` with `config`; returns `<line> <rule>` per finding. */
async function findings(config: string, files: readonly string[]): Promise<string[]> {
  const proc = Bun.spawn(
    ["bun", "lint", "--no-script", "-f", "unix", "-c", config, "--no-ignore", ...files],
    {
      cwd: ROOT,
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  return out
    .split("\n")
    .map((line) => /^[^:]+:(\d+):\d+: .*\[\w+\/([^\]]+)\]$/.exec(line))
    .filter((m) => m !== null)
    .map((m) => `${m[1] ?? ""} ${m[2] ?? ""}`);
}

const PROD_CONFIG = "tests/repo/fixtures/lint-config/production.oxlintrc.json";

test("production code may only disable rules through an approved exception", async () => {
  expect(
    await findings(PROD_CONFIG, ["tests/repo/fixtures/lint/production/unapproved.ts"]),
  ).toEqual([
    "1 livespec(approved-exceptions)",
    "5 livespec(approved-exceptions)",
    "7 livespec(approved-exceptions)",
  ]);
});

test("test code may disable rules without an approved exception", async () => {
  expect(await findings(PROD_CONFIG, ["tests/repo/fixtures/lint/testing/allowed.ts"])).toEqual([]);
});

test("every approved exception still matches a suppression in production code", async () => {
  const proc = Bun.spawn(["bun", "scripts/lint/check-exceptions.ts"], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(await new Response(proc.stderr).text()).toBe("");
  expect(await proc.exited).toBe(0);
});

test("an approved exception whose suppression is gone is reported as stale", async () => {
  const proc = Bun.spawn(
    [
      "bun",
      "scripts/lint/check-exceptions.ts",
      "tests/repo/fixtures/lint-config/stale-exceptions.json",
    ],
    { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
  );
  expect(await new Response(proc.stderr).text()).toContain(
    "no suppression of no-console above `gone();`",
  );
  expect(await proc.exited).toBe(1);
});

const dirs: string[] = [];

afterAll(async () => {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempFile(name: string, content: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "lint-rules-"));
  dirs.push(dir);
  const path = join(dir, name);
  await Bun.write(path, content);
  return path;
}

/** `bun lint --doctor` output, which lists the configured rules that do not run; it exits 0 anyway. */
async function doctor(...args: string[]): Promise<string> {
  const proc = Bun.spawn(["bun", "lint", "--no-script", "--type-aware", "--doctor", ...args], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return out + err;
}

/** The heading `--doctor` prints above the configured rules it cannot run. */
const RULES_NOT_RUN = /rules? do(es)? not run/;

test("every configured rule runs", async () => {
  const out = await doctor();

  expect(out).toContain("rules run natively");
  expect(out).not.toMatch(RULES_NOT_RUN);
});

test("the doctor check notices an unknown rule", async () => {
  const config = await tempFile(
    "unknown-rule.oxlintrc.json",
    JSON.stringify({ rules: { "eslint/no-such-rule": "error" } }),
  );

  const out = await doctor("-c", config);

  expect(out).toMatch(RULES_NOT_RUN);
  expect(out).toContain("is not supported: no-such-rule");
});

test("a lint error in a component script is reported", async () => {
  const component = await tempFile("Broken.svelte", '<script lang="ts">\n  debugger;\n</script>\n');
  const proc = Bun.spawn(
    ["bun", "lint", "--no-script", "-c", ".oxlintrc.json", "--no-ignore", component],
    { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
  );
  const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);

  expect(out).toContain("Broken.svelte");
  expect(out).toContain("no-debugger");
  expect(code).not.toBe(0);
});
