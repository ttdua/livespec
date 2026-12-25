import { afterAll, describe, expect, onTestFinished, spyOn, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Logger, VerifyRequest } from "@livespec/contracts";
import { ManualTimers, noopLogger } from "@livespec/contracts/fakes";
import { describeVerifyContract } from "@livespec/contracts/testing";
import { BunVerify } from "../src/verify/bun-verify.ts";
import { recordingLogger } from "./support/recording.ts";
import { cleanupTemp, makeTemp } from "./support/temp.ts";

afterAll(cleanupTemp);

const quote = (text: string) => text.replaceAll("'", "'\\''");

describeVerifyContract("BunVerify", () => ({
  verify: new BunVerify({ logger: noopLogger, killGraceMs: 100 }),
  cwd: makeTemp(),
  commands: {
    pass: "true",
    exit3: "exit 3",
    slow: "sleep 2",
    slowMs: 2000,
    print: (text) => `printf '%s\\n' '${quote(text)}'`,
    printLong: (bytes, last) =>
      `head -c ${bytes} /dev/zero | tr '\\0' x; printf '\\n%s\\n' '${quote(last)}'`,
  },
}));

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const POLL_ATTEMPTS = 300;
const POLL_INTERVAL_MS = 10;

/** Waits until every named file holds a pid and the adapter has armed exactly one deadline. */
async function untilStarted(cwd: string, timers: ManualTimers, files: string[]): Promise<void> {
  for (let i = 0; i < POLL_ATTEMPTS; i++) {
    const recorded = files.every((name) => {
      try {
        return readFileSync(join(cwd, name), "utf8").trim() !== "";
      } catch {
        return false;
      }
    });
    if (recorded && timers.pending() === 1) return;
    await Bun.sleep(POLL_INTERVAL_MS);
  }
  throw new Error("process did not start in time");
}

/** Gives the first chunk of `source`, then fails the read. */
function failingAfterFirstChunk(source: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  let delivered = false;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (delivered) {
        controller.error(new RangeError("pipe broke"));
        return;
      }
      delivered = true;
      const { value } = await reader.read();
      if (value !== undefined) controller.enqueue(value);
    },
  });
}

/**
 * Runs a command under a deadline that never fires. When the test finishes, passed or not, the run
 * is cancelled and waited for, so no shell is left.
 */
function runWithinTest(
  logger: Logger,
  request: Pick<VerifyRequest, "command" | "cwd" | "onOutput">,
) {
  const controller = new AbortController();
  const running = new BunVerify({ logger, timers: new ManualTimers() }).run({
    ...request,
    timeoutMs: 600_000,
    secrets: [],
    signal: controller.signal,
  });
  onTestFinished(async () => {
    controller.abort();
    await running;
  });
  return running;
}

describe("BunVerify lost output", () => {
  test("Output stream breaks", async () => {
    const logger = recordingLogger();
    const breaking = new Proxy(Bun.spawn, {
      apply(spawn, self, args) {
        const child: Bun.Subprocess = Reflect.apply(spawn, self, args);
        if (!(child.stdout instanceof ReadableStream)) throw new Error("stdout is not piped");
        Object.defineProperty(child, "stdout", { value: failingAfterFirstChunk(child.stdout) });
        return child;
      },
    });
    const spy = spyOn(Bun, "spawn").mockImplementation(breaking);
    onTestFinished(() => {
      spy.mockRestore();
    });
    const outcome = await runWithinTest(logger, { command: "printf first-chunk", cwd: makeTemp() });
    expect(outcome).toMatchObject({ kind: "green", exitCode: 0, outputTail: "first-chunk" });
    expect(logger.entries).toEqual([
      { level: "warn", msg: "verify output not read", fields: { error: "RangeError" } },
    ]);
  });

  test.each([
    { exitCode: 0, kind: "green" },
    { exitCode: 1, kind: "red" },
  ])("Throwing output listener ($kind)", async ({ exitCode, kind }) => {
    const logger = recordingLogger();
    const cwd = makeTemp();
    let calls = 0;
    const outcome = await runWithinTest(logger, {
      command: `mkfifo ack; exec 3<>ack; echo a; read _ <&3; echo b; read _ <&3; echo c; exit ${exitCode}`,
      cwd,
      onOutput: () => {
        calls++;
        if (calls < 3) writeFileSync(join(cwd, "ack"), "\n", { flag: "r+" });
        throw new RangeError("listener bug");
      },
    });
    expect(outcome).toMatchObject({ kind, exitCode, outputTail: "a\nb\nc\n" });
    expect(calls).toBe(3);
    expect(logger.entries).toEqual([
      { level: "warn", msg: "verify output listener failed", fields: { error: "RangeError" } },
    ]);
  });
});

describe("BunVerify specifics", () => {
  const verify = new BunVerify({ logger: noopLogger, killGraceMs: 100 });

  test("Parent environment stays out", async () => {
    process.env.LIVESPEC_TEST_SECRET = "s3cret";
    try {
      const outcome = await verify.run({
        command: "env",
        cwd: makeTemp(),
        timeoutMs: 5000,
        secrets: [],
      });
      expect(outcome.outputTail).not.toContain("s3cret");
      expect(outcome.outputTail).not.toContain("LC_ALL");
      expect(outcome.outputTail).not.toContain("GIT_TERMINAL_PROMPT");
    } finally {
      delete process.env.LIVESPEC_TEST_SECRET;
    }
  });

  test("Descendants are stopped on timeout", async () => {
    const cwd = makeTemp();
    const timers = new ManualTimers();
    const manual = new BunVerify({ logger: noopLogger, killGraceMs: 100, timers });
    const running = manual.run({
      command: "(sleep 30 & echo $! > grandchild.pid; wait) & sleep 30",
      cwd,
      timeoutMs: 600_000,
      secrets: [],
    });
    await untilStarted(cwd, timers, ["grandchild.pid"]);
    const fired = performance.now();
    expect(timers.runPending()).toBe(1);
    const outcome = await running;
    expect(outcome.kind).toBe("cannot-run");
    if (outcome.kind === "cannot-run") expect(outcome.reason).toBe("timeout");
    expect(performance.now() - fired).toBeLessThan(1000);
    const pid = Number(readFileSync(join(cwd, "grandchild.pid"), "utf8").trim());
    expect(pid).toBeGreaterThan(1);
    for (let i = 0; i < 20 && alive(pid); i++) await Bun.sleep(50);
    expect(alive(pid)).toBe(false);
  });

  test("a leftover background process does not turn a clean exit into a timeout", async () => {
    const started = performance.now();
    const outcome = await verify.run({
      command: "sleep 30 & echo done; exit 0",
      cwd: makeTemp(),
      timeoutMs: 5000,
      secrets: [],
    });
    expect(outcome.kind).toBe("green");
    expect(outcome.outputTail).toContain("done");
    expect(performance.now() - started).toBeLessThan(5000);
  });

  test("a process ignoring TERM is killed and the pipe abandoned", async () => {
    const cwd = makeTemp();
    const timers = new ManualTimers();
    const manual = new BunVerify({ logger: noopLogger, killGraceMs: 100, timers });
    const running = manual.run({
      command:
        "trap '' TERM; (trap '' TERM; echo $$ > gc.pid; sleep 30) & echo $$ > leader.pid; wait",
      cwd,
      timeoutMs: 600_000,
      secrets: [],
    });
    await untilStarted(cwd, timers, ["gc.pid", "leader.pid"]);
    expect(timers.runPending()).toBe(1);
    const outcome = await running;
    expect(outcome.kind).toBe("cannot-run");
    if (outcome.kind === "cannot-run") expect(outcome.reason).toBe("timeout");
    for (const name of ["gc.pid", "leader.pid"]) {
      const pid = Number(readFileSync(join(cwd, name), "utf8").trim());
      for (let i = 0; i < 20 && alive(pid); i++) await Bun.sleep(50);
      expect(alive(pid)).toBe(false);
    }
  });

  test("no onOutput call after run resolves", async () => {
    let resolved = false;
    let late = 0;
    await verify.run({
      command: "echo a; sleep 30 & echo b",
      cwd: makeTemp(),
      timeoutMs: 5000,
      secrets: [],
      onOutput: () => {
        if (resolved) late++;
      },
    });
    resolved = true;
    await Bun.sleep(200);
    expect(late).toBe(0);
  });

  test("spawn error", async () => {
    const dir = makeTemp();
    const file = join(dir, "file");
    writeFileSync(file, "x");
    const outcome = await verify.run({ command: "true", cwd: file, timeoutMs: 5000, secrets: [] });
    expect(outcome.kind).toBe("cannot-run");
    if (outcome.kind === "cannot-run")
      expect(["no-directory", "spawn-error"]).toContain(outcome.reason);
  });

  test("already aborted", async () => {
    const cwd = makeTemp();
    mkdirSync(join(cwd, "d"));
    const controller = new AbortController();
    controller.abort();
    const outcome = await verify.run({
      command: "touch spawned",
      cwd,
      timeoutMs: 5000,
      secrets: [],
      signal: controller.signal,
    });
    expect(outcome.kind).toBe("cannot-run");
    if (outcome.kind === "cannot-run") expect(outcome.reason).toBe("cancelled");
    expect(await Bun.file(join(cwd, "spawned")).exists()).toBe(false);
  });

  test("stderr is in the tail", async () => {
    const outcome = await verify.run({
      command: "echo out; echo err >&2",
      cwd: makeTemp(),
      timeoutMs: 5000,
      secrets: [],
    });
    expect(outcome.outputTail.indexOf("out")).toBeGreaterThanOrEqual(0);
    expect(outcome.outputTail.indexOf("err")).toBeGreaterThan(outcome.outputTail.indexOf("out"));
  });

  test("signal not sent by us is red", async () => {
    const outcome = await verify.run({
      command: "kill -9 $$",
      cwd: makeTemp(),
      timeoutMs: 5000,
      secrets: [],
    });
    expect(outcome.kind).toBe("red");
    if (outcome.kind === "red") {
      expect(outcome.exitCode).toBeNull();
      expect(outcome.signal).toBe("SIGKILL");
    }
  });
});
