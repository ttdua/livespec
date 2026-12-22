import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFile, rm, stat, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describeLoggerContract } from "@livespec/contracts/testing";
import { createFileLogger, DEFAULT_MAX_BYTES, DEFAULT_MAX_FILES } from "../src/file-logger.ts";
import { fixedClock, modeOf, tempDir } from "./test-support.ts";
import { existsSync } from "node:fs";

let root: string;
let dir: string;

beforeEach(async () => {
  root = await tempDir("logging-file-");
  dir = join(root, "logs");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("createFileLogger", () => {
  test("files created on start with private modes", async () => {
    const logger = createFileLogger({ dir, level: "info", clock: fixedClock() });
    logger.close();

    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    const file = join(dir, "livespec.log");
    expect((await stat(file)).size).toBe(0);
    expect(await modeOf(file)).toBe(0o600);
  });

  test("JSON line with child fields at the injected time", async () => {
    const logger = createFileLogger({ dir, level: "info", clock: fixedClock() });
    logger.child({ module: "store" }).info("opened", { path: "/x" });
    logger.close();

    const lines = (await readFile(join(dir, "livespec.log"), "utf8")).trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toEqual({
      time: "2026-01-01T00:00:00.000Z",
      level: "info",
      msg: "opened",
      module: "store",
      path: "/x",
    });
  });

  test("level filtering", async () => {
    const logger = createFileLogger({ dir, level: "warn", clock: fixedClock() });
    logger.info("dropped");
    logger.error("kept");
    logger.close();

    const text = await readFile(join(dir, "livespec.log"), "utf8");
    expect(text).not.toContain("dropped");
    expect(text).toContain('"msg":"kept"');
  });

  test("write failure does not throw and reports each failure", async () => {
    const errors: unknown[] = [];
    const logger = createFileLogger({
      dir,
      level: "info",
      clock: fixedClock(),
      onError: (error) => errors.push(error),
    });
    const file = join(dir, "livespec.log");
    await rm(file);
    await mkdir(file);

    expect(() => logger.info("lost")).not.toThrow();
    expect(() => logger.info("lost again")).not.toThrow();
    logger.close();

    expect(errors).toHaveLength(2);
    expect(errors[0]).toBeInstanceOf(Error);
  });

  test("throwing onError does not throw to the caller", async () => {
    const logger = createFileLogger({
      dir,
      level: "info",
      clock: fixedClock(),
      onError: () => {
        throw new Error("reporter down");
      },
    });
    const file = join(dir, "livespec.log");
    await rm(file);
    await mkdir(file);

    expect(() => logger.info("lost")).not.toThrow();
    logger.close();
  });

  test("close stops writing", async () => {
    const logger = createFileLogger({ dir, level: "info", clock: fixedClock() });
    logger.info("before");
    logger.close();
    logger.info("after");

    const text = await readFile(join(dir, "livespec.log"), "utf8");
    expect(text).toContain('"msg":"before"');
    expect(text).not.toContain('"msg":"after"');
  });

  test("default limits are 10 MiB and 5 rotated files", () => {
    expect(DEFAULT_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(DEFAULT_MAX_FILES).toBe(5);
  });

  test("default size limit rotates on the entry that crosses 10 MiB", async () => {
    const logger = createFileLogger({ dir, level: "info", clock: fixedClock() });
    const chunk = "c".repeat(1024 * 1024);
    for (let i = 0; i < 9; i++) logger.info("chunk", { chunk });
    expect(existsSync(join(dir, "livespec.1.log"))).toBe(false);
    logger.info("crossing", { chunk });
    logger.close();

    expect(existsSync(join(dir, "livespec.1.log"))).toBe(true);
    expect((await stat(join(dir, "livespec.1.log"))).size).toBeGreaterThan(9 * 1024 * 1024);
    expect((await stat(join(dir, "livespec.log"))).size).toBeLessThan(DEFAULT_MAX_BYTES);
  });

  test("rejects non-positive limits", () => {
    const base = { dir, level: "info" as const, clock: fixedClock() };
    expect(() => createFileLogger({ ...base, maxBytes: 0 })).toThrow(RangeError);
    expect(() => createFileLogger({ ...base, maxFiles: 0 })).toThrow(RangeError);
  });

  describeLoggerContract("file logger", () => ({
    logger: createFileLogger({ dir: join(root, "contract"), level: "debug", clock: fixedClock() }),
  }));
});
