import { describe, expect, test } from "bun:test";
import type { VerifyOutcome, VerifyPort } from "../../src/ports/verify/port.ts";

type CannotRunReason = Extract<VerifyOutcome, { kind: "cannot-run" }>["reason"];

export type VerifySubject = {
  verify: VerifyPort;
  cwd: string;
  commands: {
    pass: string;
    exit3: string;
    slow: string;
    slowMs: number;
    print(text: string): string;
    printLong(bytes: number, lastLine: string): string;
  };
};

function expectCannotRun(outcome: VerifyOutcome, reason: CannotRunReason) {
  expect(outcome.kind).toBe("cannot-run");
  if (outcome.kind === "cannot-run") expect(outcome.reason).toBe(reason);
  expect(outcome.durationMs).toBeGreaterThanOrEqual(0);
}

/** Behaviour every `VerifyPort` must satisfy; run against each adapter and fake. */
export function describeVerifyContract(
  label: string,
  setup: () => VerifySubject | Promise<VerifySubject>,
) {
  describe(`Verify contract: ${label}`, () => {
    test("exit zero is green", async () => {
      const { verify, cwd, commands } = await setup();
      const outcome = await verify.run({
        command: commands.pass,
        cwd,
        timeoutMs: commands.slowMs * 10,
        secrets: [],
      });
      expect(outcome.kind).toBe("green");
      if (outcome.kind === "green") expect(outcome.exitCode).toBe(0);
      expect(outcome.durationMs).toBeGreaterThanOrEqual(0);
    });

    test("non-zero exit is red", async () => {
      const { verify, cwd, commands } = await setup();
      const outcome = await verify.run({
        command: commands.exit3,
        cwd,
        timeoutMs: commands.slowMs * 10,
        secrets: [],
      });
      expect(outcome.kind).toBe("red");
      if (outcome.kind === "red") expect(outcome.exitCode).toBe(3);
      expect(outcome.durationMs).toBeGreaterThanOrEqual(0);
    });

    test("missing command cannot run", async () => {
      const { verify, cwd, commands } = await setup();
      const outcome = await verify.run({
        command: "livespec-no-such-command-xyz",
        cwd,
        timeoutMs: commands.slowMs * 10,
        secrets: [],
      });
      expectCannotRun(outcome, "not-found");
    });

    test("timeout cannot run", async () => {
      const { verify, cwd, commands } = await setup();
      const outcome = await verify.run({
        command: commands.slow,
        cwd,
        timeoutMs: commands.slowMs / 4,
        secrets: [],
      });
      expectCannotRun(outcome, "timeout");
    });

    test("cancellation cannot run", async () => {
      const { verify, cwd, commands } = await setup();
      const controller = new AbortController();
      const pending = verify.run({
        command: commands.slow,
        cwd,
        timeoutMs: commands.slowMs * 10,
        secrets: [],
        signal: controller.signal,
      });
      controller.abort();
      expectCannotRun(await pending, "cancelled");
    });

    test("missing directory cannot run", async () => {
      const { verify, cwd, commands } = await setup();
      const outcome = await verify.run({
        command: commands.pass,
        cwd: `${cwd}/missing`,
        timeoutMs: commands.slowMs * 10,
        secrets: [],
      });
      expectCannotRun(outcome, "no-directory");
    });

    test("secrets are redacted", async () => {
      const { verify, cwd, commands } = await setup();
      const outcome = await verify.run({
        command: commands.print("tok-123"),
        cwd,
        timeoutMs: commands.slowMs * 10,
        secrets: ["tok-123"],
      });
      expect(outcome.outputTail).toContain("[redacted]");
      expect(outcome.outputTail).not.toContain("tok-123");
    });

    test("progress tail is redacted", async () => {
      const { verify, cwd, commands } = await setup();
      const tails: string[] = [];
      await verify.run({
        command: commands.print("tok-123"),
        cwd,
        timeoutMs: commands.slowMs * 10,
        secrets: ["tok-123"],
        onOutput: (tail) => tails.push(tail),
      });
      expect(tails.length).toBeGreaterThanOrEqual(1);
      for (const tail of tails) expect(tail).not.toContain("tok-123");
    });

    test("throwing progress callback is ignored", async () => {
      const { verify, cwd, commands } = await setup();
      const outcome = await verify.run({
        command: commands.pass,
        cwd,
        timeoutMs: commands.slowMs * 10,
        secrets: [],
        onOutput: () => {
          throw new Error("x");
        },
      });
      expect(outcome.kind).toBe("green");
    });

    test("output is truncated to its tail", async () => {
      const { verify, cwd, commands } = await setup();
      const outcome = await verify.run({
        command: commands.printLong(20000, "LAST"),
        cwd,
        timeoutMs: commands.slowMs * 10,
        secrets: [],
      });
      expect(new TextEncoder().encode(outcome.outputTail).length).toBeLessThanOrEqual(8192);
      expect(outcome.outputTail.trimEnd().endsWith("LAST")).toBe(true);
    });
  });
}
