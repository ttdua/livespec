import { expect, test } from "bun:test";
import { ROOT } from "./helpers.ts";

test("a broken fake fails its suite", async () => {
  const proc = Bun.spawn(
    [process.execPath, "test", "./tests/repo/fixtures/broken-clock.fixture.ts"],
    {
      cwd: ROOT,
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  expect(code).not.toBe(0);
  expect(out + err).toContain("returned dates are independent");
});
