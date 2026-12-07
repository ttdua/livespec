import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileLogger } from "./file-logger.ts";
import { ManualClock } from "@livespec/contracts/fakes";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "logging-rotation-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const clock = () => new ManualClock(new Date("2026-01-01T00:00:00Z"));
const mode = async (path: string) => (await stat(path)).mode & 0o777;

describe("size-based rotation", () => {
  test("rotates to livespec.1.log and livespec.2.log and drops the rest", async () => {
    const logger = createFileLogger({
      dir,
      level: "info",
      clock: clock(),
      maxBytes: 1024,
      maxFiles: 2,
    });
    const payload = "x".repeat(200);
    for (let i = 0; i < 20; i++) logger.info("entry", { i, payload });
    logger.close();

    expect(existsSync(join(dir, "livespec.log"))).toBe(true);
    expect(existsSync(join(dir, "livespec.1.log"))).toBe(true);
    expect(existsSync(join(dir, "livespec.2.log"))).toBe(true);
    expect(existsSync(join(dir, "livespec.3.log"))).toBe(false);
    for (const name of ["livespec.log", "livespec.1.log", "livespec.2.log"]) {
      expect((await stat(join(dir, name))).size).toBeLessThanOrEqual(1024);
    }
  });
});

describe("oversized entry", () => {
  test("small entry rotated out, oversized entry written alone, both private", async () => {
    const logger = createFileLogger({
      dir,
      level: "info",
      clock: clock(),
      maxBytes: 1024,
      maxFiles: 5,
    });
    logger.info("small", { k: "v" });
    const big = "y".repeat(2048);
    logger.info("big", { big });
    logger.close();

    const rotated = await readFile(join(dir, "livespec.1.log"), "utf8");
    const active = await readFile(join(dir, "livespec.log"), "utf8");
    expect(rotated).toContain('"msg":"small"');
    expect(active.trim().split("\n")).toHaveLength(1);
    expect(active).toContain('"msg":"big"');
    expect(await mode(join(dir, "livespec.1.log"))).toBe(0o600);
    expect(await mode(join(dir, "livespec.log"))).toBe(0o600);
  });

  test("empty file is not rotated for an oversized entry", async () => {
    const logger = createFileLogger({
      dir,
      level: "info",
      clock: clock(),
      maxBytes: 1024,
      maxFiles: 5,
    });
    logger.info("big", { big: "z".repeat(2048) });
    logger.close();

    expect(existsSync(join(dir, "livespec.1.log"))).toBe(false);
    const active = await readFile(join(dir, "livespec.log"), "utf8");
    expect(active).toContain('"msg":"big"');
  });
});
