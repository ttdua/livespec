import { expect, test } from "bun:test";
import { ROOT } from "./helpers";

const DIR = "tests/repo/fixtures/lint";
const FIXTURE = `${DIR}/floating-async-expect.ts`;

/** Lints the fixture with the repository's bun:test plugin only; returns the reported line numbers. */
async function reportedLines(): Promise<string[]> {
  const proc = Bun.spawn(
    [
      "bunx",
      "oxlint",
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
  const proc = Bun.spawn(["bunx", "oxlint", "-f", "unix", "-c", config, "--no-ignore", ...files], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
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
