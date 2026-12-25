import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describeLoggerContract } from "@livespec/contracts/testing";
import { createFileLogger, type FileLogger } from "@livespec/logging";
import { createForwardingLogger } from "../src/logger.ts";
import { createRecordingSentry } from "./testing.ts";

const clock = { now: () => new Date("2026-01-01T00:00:00.000Z") };
let dir: string;
let file: FileLogger;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "telemetry-logger-"));
  file = createFileLogger({ dir, level: "info", clock });
});
afterEach(async () => {
  file.close();
  await rm(dir, { recursive: true, force: true });
});

const lines = async () =>
  (await readFile(join(dir, "livespec.log"), "utf8")).trim().split("\n").filter(Boolean);

describeLoggerContract("forwarding logger", () => {
  const d = `${tmpdir()}/telemetry-contract-${crypto.randomUUID()}`;
  const f = createFileLogger({ dir: d, level: "info", clock });
  return {
    logger: createForwardingLogger(f, createRecordingSentry(), { logs: true, level: "info" }),
  };
});

describe("createForwardingLogger", () => {
  test("warn goes to file and to Sentry log", async () => {
    const sentry = createRecordingSentry();
    createForwardingLogger(file, sentry, { logs: true, level: "info" }).warn("w", { a: 1 });
    expect(await lines()).toHaveLength(1);
    expect(sentry.logs).toEqual([
      { level: "warn", message: "w", attributes: { a: 1 }, traceId: undefined },
    ]);
  });

  test("entries below the level are not forwarded", async () => {
    const sentry = createRecordingSentry();
    createForwardingLogger(file, sentry, { logs: true, level: "info" }).debug("d");
    expect(sentry.logs).toHaveLength(0);
    expect(await lines()).toHaveLength(0);
  });

  test("logs false sends nothing", async () => {
    const sentry = createRecordingSentry();
    createForwardingLogger(file, sentry, { logs: false, level: "info" }).error("e");
    expect(sentry.logs).toHaveLength(0);
    expect(await lines()).toHaveLength(1);
  });

  const forwardingWarnings = async () =>
    (await lines())
      .map((line): unknown => JSON.parse(line))
      .filter((entry) => JSON.stringify(entry).includes("telemetry log forwarding failed"));

  test("Forwarding failure is swallowed", async () => {
    const sentry = createRecordingSentry();
    sentry.log.info = () => {
      throw new Error("sdk");
    };
    const logger = createForwardingLogger(file, sentry, { logs: true, level: "info" });
    logger.info("one");
    logger.child({ module: "store" }).info("two");
    logger.info("three");
    expect(await lines()).toHaveLength(4);
    expect(await forwardingWarnings()).toEqual([
      expect.objectContaining({ level: "warn", error: "Error" }),
    ]);
  });

  test("Forwarding fails again after it recovered", async () => {
    const sentry = createRecordingSentry();
    let down = true;
    sentry.log.info = () => {
      if (down) throw new Error("sdk");
    };
    const logger = createForwardingLogger(file, sentry, { logs: true, level: "info" });
    logger.info("one");
    down = false;
    logger.info("two");
    down = true;
    logger.info("three");
    expect(await forwardingWarnings()).toHaveLength(2);
  });

  test("fields are scrubbed", () => {
    const sentry = createRecordingSentry();
    createForwardingLogger(file, sentry, { logs: true, level: "info" }).info("m", { prompt: "p" });
    expect(sentry.logs[0]?.attributes).toEqual({ prompt: "[Filtered]" });
  });

  test("child fields reach both", async () => {
    const sentry = createRecordingSentry();
    createForwardingLogger(file, sentry, { logs: true, level: "info" })
      .child({ module: "store" })
      .info("m", { b: 2 });
    expect(sentry.logs[0]?.attributes).toEqual({ module: "store", b: 2 });
    expect(JSON.parse((await lines())[0] ?? "")).toMatchObject({ module: "store", b: 2 });
  });
});
