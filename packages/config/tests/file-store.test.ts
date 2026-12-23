import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigError } from "../src/errors.ts";
import { createConfigFileStore, nodeAtomicFs } from "../src/file-store.ts";

let dir: string;
let path: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-store-"));
  path = join(dir, "config.toml");
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const mode = async () => (await stat(path)).mode & 0o777;

describe("createConfigFileStore", () => {
  test("Write sets mode 0600", async () => {
    const store = createConfigFileStore(path);
    await store.write({ log: { level: "warn" } });
    expect(await mode()).toBe(0o600);
    await chmod(path, 0o644);
    await store.write({ log: { level: "error" } });
    expect(await mode()).toBe(0o600);
    expect(await store.read()).toEqual({ log: { level: "error" } });
  });

  test("Failure mid-write keeps the old file", async () => {
    await writeFile(path, '[log]\nlevel = "warn"\n');
    const store = createConfigFileStore(path, {
      ...nodeAtomicFs,
      rename: () => Promise.reject(new Error("boom")),
    });
    await expect(store.write({ log: { level: "error" } })).rejects.toThrow("boom");
    expect(await readFile(path, "utf8")).toBe('[log]\nlevel = "warn"\n');
    expect((await readdir(dir)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  test("The parent directory is synced after the rename", async () => {
    const calls: string[] = [];
    const store = createConfigFileStore(path, {
      ...nodeAtomicFs,
      rename: async (from, to) => {
        calls.push("rename");
        await nodeAtomicFs.rename(from, to);
      },
      syncDir: async (target) => {
        calls.push(`syncDir:${target}`);
      },
    });
    await store.write({ log: { level: "warn" } });
    expect(calls).toEqual(["rename", `syncDir:${dir}`]);
  });

  test("A failing directory sync does not fail the write", async () => {
    const store = createConfigFileStore(path, {
      ...nodeAtomicFs,
      syncDir: () => Promise.reject(new Error("EINVAL")),
    });
    await store.write({ log: { level: "warn" } });
    expect(await store.read()).toEqual({ log: { level: "warn" } });
  });

  test("A synchronously throwing syncDir is ignored after the rename", async () => {
    const store = createConfigFileStore(path, {
      ...nodeAtomicFs,
      syncDir: () => {
        throw new Error("sync boom");
      },
    });
    await store.write({ log: { level: "warn" } });
    expect(await store.read()).toEqual({ log: { level: "warn" } });
    expect((await readdir(dir)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  test("Invalid write is refused", async () => {
    const before = '[log]\nlevel = "warn"\n';
    await writeFile(path, before);
    const store = createConfigFileStore(path);
    await expect(store.write({ telemetry: { traces_sample_rate: 2 } })).rejects.toBeInstanceOf(
      ConfigError,
    );
    expect(await readFile(path, "utf8")).toBe(before);
  });

  test("Malformed file is not overwritten", async () => {
    await writeFile(path, "a = ");
    const store = createConfigFileStore(path);
    await expect(store.write({ log: { level: "info" } })).rejects.toBeInstanceOf(ConfigError);
    expect(await readFile(path, "utf8")).toBe("a = ");
  });

  test("A missing file reads as empty", async () => {
    expect(await createConfigFileStore(path).read()).toEqual({});
  });

  test("A missing parent directory rejects and leaves no temp file", async () => {
    const store = createConfigFileStore(join(dir, "nope", "config.toml"));
    await expect(store.write({ log: { level: "info" } })).rejects.toThrow();
    expect(await readdir(dir)).toEqual([]);
  });
});
