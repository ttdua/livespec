import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createAgentSandbox, type SandboxRunner } from "../../src/sandbox/sandbox.ts";
import { recordingLogger } from "../testing/testbed.ts";
import { FOUND, freshDataDir, prober, removeDataDirs } from "./support.ts";

afterEach(removeDataDirs);

const sandboxOf = (o: Partial<Parameters<typeof createAgentSandbox>[0]> = {}) =>
  createAgentSandbox({
    dataDir: freshDataDir(),
    logger: recordingLogger(),
    platform: "linux",
    which: FOUND,
    gitConfigFiles: async () => [],
    env: process.env,
    ...o,
  });

const linux = (run: SandboxRunner) => sandboxOf({ run }).check();

const checkFailed = (error: string, code?: string) => ({
  level: "warn",
  msg: "sandbox check failed",
  fields: { error, code },
});

const NOT_STARTED = { ok: false, reason: "the sandbox did not start" } as const;

describe("sandbox check", () => {
  test.each(["darwin", "linux"] as const)("Host without nono on %s", async (platform) => {
    const p = prober(() => ["scratch"]);
    const sandbox = sandboxOf({ platform, which: () => null, run: p.run });
    expect(await sandbox.check()).toEqual({ ok: false, reason: "nono is not installed" });
    expect(p.runs).toEqual([]);
  });

  test("nono is looked up on the PATH of the given environment", async () => {
    const sandbox = createAgentSandbox({
      dataDir: freshDataDir(),
      logger: recordingLogger(),
      env: { PATH: "" },
    });
    expect(await sandbox.check()).toEqual({ ok: false, reason: "nono is not installed" });
  });

  test("the probe reads the PATH of the given environment", async () => {
    const onPath = freshDataDir();
    const p = prober(() => ["scratch"]);
    let profile = "";
    const run: SandboxRunner = async (a) => {
      const file = a.args[a.args.indexOf("--profile") + 1];
      if (a.args.includes("--profile") && file !== undefined) profile = readFileSync(file, "utf8");
      return p.run(a);
    };
    await sandboxOf({ run, env: { PATH: onPath } }).check();
    expect(profile).toContain(onPath);
  });

  test("Untested version", async () => {
    const p = prober(() => ["scratch"], { version: "nono 0.85.0\n" });
    expect(await linux(p.run)).toEqual({
      ok: false,
      reason: "nono 0.85.0 is not supported, install 0.84.x",
    });
    expect(p.runs).toEqual([{ command: FOUND(), args: ["--version"] }]);
  });

  test("an output without a version is an unknown version", async () => {
    const p = prober(() => ["scratch"], { version: "nono\n" });
    expect(await linux(p.run)).toEqual({ ok: false, reason: "the version of nono is unknown" });
    expect(p.runs).toHaveLength(1);
  });

  test("Unsupported platform", async () => {
    const p = prober(() => ["scratch"]);
    expect(await sandboxOf({ platform: "win32", run: p.run }).check()).toEqual({
      ok: false,
      reason: "sandboxes are not supported on win32",
    });
    expect(p.runs).toEqual([]);
  });

  test("probes inside the data directory when only the scratch write works, and cleans up", async () => {
    const dataDir = freshDataDir();
    const p = prober(() => ["scratch"]);
    expect(await sandboxOf({ dataDir, run: p.run }).check()).toEqual({ ok: true });
    expect(dirname(p.probed[0] ?? "")).toBe(join(dataDir, "sandbox"));
    expect(existsSync(p.probed[0] ?? "")).toBe(false);
  });

  test("the first check removes leftover profiles", async () => {
    const dataDir = freshDataDir();
    const leftover = join(dataDir, "sandbox/x.json");
    mkdirSync(dirname(leftover));
    writeFileSync(leftover, "{}");
    await sandboxOf({ dataDir, run: prober(() => ["scratch"]).run }).check();
    expect(existsSync(leftover)).toBe(false);
  });

  test("a data directory in a temporary folder fails before the probe", async () => {
    const dataDir = mkdtempSync(join(process.platform === "darwin" ? tmpdir() : "/tmp", "ls-"));
    try {
      const p = prober(() => ["scratch"]);
      const sandbox = sandboxOf({
        dataDir,
        platform: process.platform === "darwin" ? "darwin" : "linux",
        run: p.run,
      });
      expect(await sandbox.check()).toEqual({
        ok: false,
        reason: "the data directory lies in a temporary folder",
      });
      expect(p.probed).toEqual([]);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  test.skipIf(process.getuid?.() === 0)("Probe folder stays behind", async () => {
    const logger = recordingLogger();
    let stuck = "";
    const p = prober(() => ["scratch"]);
    const run: SandboxRunner = async (a) => {
      const answer = await p.run(a);
      if (a.args[0] !== "--version") {
        stuck = join(p.probed[0] ?? "", "stuck");
        mkdirSync(join(stuck, "kept"), { recursive: true });
        chmodSync(stuck, 0o555);
      }
      return answer;
    };
    try {
      expect(await sandboxOf({ run, logger }).check()).toEqual({ ok: true });
    } finally {
      chmodSync(stuck, 0o755);
    }
    expect(logger.logs).toEqual([
      {
        level: "warn",
        msg: "sandbox probe folder not removed",
        fields: { code: expect.any(String) },
      },
    ]);
  });

  test("Sandbox that does not lock", async () => {
    const p = prober(() => ["locked", "scratch"]);
    expect(await linux(p.run)).toEqual({ ok: false, reason: "the sandbox did not lock a folder" });
  });

  test("a sandbox that does not start reports the first stderr line, cut", async () => {
    const line = "nono: ".padEnd(300, "x");
    const p = prober(() => [], { stderr: `${line}\nsecond line\n` });
    expect(await linux(p.run)).toEqual({
      ok: false,
      reason: `the sandbox did not start: ${line.slice(0, 200)}`,
    });
  });

  test("a runner that rejects is a failed check", async () => {
    expect(await linux(() => Promise.reject(new Error("secret")))).toEqual(NOT_STARTED);
  });

  test("Unexpected error in the check", async () => {
    const p = prober(() => ["scratch"]);
    const logger = recordingLogger();
    const sandbox = sandboxOf({ dataDir: "/dev/null/no-such-folder", run: p.run, logger });
    expect(await sandbox.check()).toEqual(NOT_STARTED);
    expect(p.probed).toEqual([]);
    expect(logger.logs).toEqual([checkFailed("Error", "ENOTDIR")]);
  });

  test("a lookup that throws is a failed check, and is tried again", async () => {
    let broken = true;
    const which = () => {
      if (broken) throw new Error("secret");
      return FOUND();
    };
    const logger = recordingLogger();
    const sandbox = sandboxOf({ which, run: prober(() => ["scratch"]).run, logger });
    expect(await sandbox.check()).toEqual(NOT_STARTED);
    expect(await sandbox.check()).toEqual(NOT_STARTED);
    broken = false;
    expect(await sandbox.check()).toEqual({ ok: true });
    expect(logger.logs).toEqual([checkFailed("Error"), checkFailed("Error")]);
  });

  test("Fixed host is noticed", async () => {
    let fixed = false;
    const p = prober(() => (fixed ? ["scratch"] : []));
    const sandbox = sandboxOf({ run: p.run });
    expect((await sandbox.check()).ok).toBe(false);
    fixed = true;
    expect(await sandbox.check()).toEqual({ ok: true });
    expect(await sandbox.check()).toEqual({ ok: true });
    expect(p.runs).toHaveLength(4);
  });

  test("a nono installed after a failed check is found", async () => {
    let installed = false;
    const sandbox = sandboxOf({
      which: () => (installed ? FOUND() : null),
      run: prober(() => ["scratch"]).run,
    });
    expect((await sandbox.check()).ok).toBe(false);
    installed = true;
    expect(await sandbox.check()).toEqual({ ok: true });
  });

  test("concurrent checks share one run", async () => {
    const p = prober(() => ["scratch"]);
    const sandbox = sandboxOf({ run: p.run });
    await Promise.all([sandbox.check(), sandbox.check()]);
    expect(p.runs).toHaveLength(2);
  });
});
