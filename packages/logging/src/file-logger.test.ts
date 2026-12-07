import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describeLoggerContract } from "@livespec/contracts/testing";
import { ManualClock } from "@livespec/contracts/fakes";
import { createFileLogger } from "./file-logger.ts";

let root: string;
let dir: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "logging-file-"));
  dir = join(root, "logs");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const clock = () => new ManualClock(new Date("2026-01-01T00:00:00Z"));
const mode = async (path: string) => (await stat(path)).mode & 0o777;

describe("createFileLogger", () => {
  test("files created on start with private modes", async () => {
    const logger = createFileLogger({ dir, level: "info", clock: clock() });
    logger.close();

    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    const file = join(dir, "livespec.log");
    expect((await stat(file)).size).toBe(0);
    expect(await mode(file)).toBe(0o600);
  });

  test("JSON line with child fields at the injected time", async () => {
    const logger = createFileLogger({ dir, level: "info", clock: clock() });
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
    const logger = createFileLogger({ dir, level: "warn", clock: clock() });
    logger.info("dropped");
    logger.error("kept");
    logger.close();

    const text = await readFile(join(dir, "livespec.log"), "utf8");
    expect(text).not.toContain("dropped");
    expect(text).toContain('"msg":"kept"');
  });

  test("write failure does not throw", async () => {
    const errors: unknown[] = [];
    const logger = createFileLogger({
      dir,
      level: "info",
      clock: clock(),
      onError: (error) => errors.push(error),
    });
    const file = join(dir, "livespec.log");
    await rm(file);
    await mkdir(file);

    expect(() => logger.info("lost")).not.toThrow();
    logger.close();

    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(Error);
  });

  test("close stops writing", async () => {
    const logger = createFileLogger({ dir, level: "info", clock: clock() });
    logger.info("before");
    logger.close();
    logger.info("after");

    const text = await readFile(join(dir, "livespec.log"), "utf8");
    expect(text).toContain('"msg":"before"');
    expect(text).not.toContain('"msg":"after"');
  });

  describeLoggerContract("file logger", () => ({
    logger: createFileLogger({ dir: join(root, "contract"), level: "debug", clock: clock() }),
  }));
});
