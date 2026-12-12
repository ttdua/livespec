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
    .filter((line) => line.startsWith(FIXTURE) && line.includes("bun-test(await-async-expect)"))
    .map((line) => line.split(":")[1] ?? "");
}

test("async bun:test assertions that are neither awaited nor returned fail lint", async () => {
  expect(await reportedLines()).toEqual(["6", "7"]);
});

test("the repository lint config enables the bun:test rule", async () => {
  const config: unknown = await Bun.file(`${ROOT}/.oxlintrc.json`).json();
  expect(config).toMatchObject({
    jsPlugins: ["./scripts/lint/bun-test-plugin.ts"],
    rules: { "bun-test/await-async-expect": "error" },
  });
});
