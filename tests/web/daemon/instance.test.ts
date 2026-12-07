import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acquireInstance } from "../../../apps/web/src/lib/server/daemon/instance.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-inst-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const file = () => join(dir, "instance.json");
const read = async () => JSON.parse(await readFile(file(), "utf8"));
const base = (over: Partial<Parameters<typeof acquireInstance>[0]> = {}) => ({
  dir,
  pid: 1,
  isAlive: () => false,
  probe: async () => false,
  sleep: async () => {},
  ...over,
});

describe("acquireInstance", () => {
  test("empty dir acquires, records and releases", async () => {
    const r = await acquireInstance(base());
    if (r.kind !== "acquired") throw new Error("expected acquired");
    expect((await stat(file())).mode & 0o777).toBe(0o600);
    expect(await read()).toEqual({ pid: 1, port: null, token: "" });
    await r.record(4317, "T");
    expect(await read()).toEqual({ pid: 1, port: 4317, token: "T" });
    expect((await stat(file())).mode & 0o777).toBe(0o600);
    await r.release();
    expect(await Bun.file(file()).exists()).toBe(false);
  });

  test("release leaves a file owned by another pid", async () => {
    const r = await acquireInstance(base());
    await writeFile(file(), JSON.stringify({ pid: 9, port: 1, token: "x" }));
    if (r.kind === "acquired") await r.release();
    expect((await read()).pid).toBe(9);
  });

  test("live instance with healthy probe is running", async () => {
    const raw = JSON.stringify({ pid: 42, port: 4317, token: "T" });
    await writeFile(file(), raw);
    const r = await acquireInstance(base({ isAlive: () => true, probe: async () => true }));
    expect(r).toEqual({ kind: "running", port: 4317, token: "T" });
    expect(await readFile(file(), "utf8")).toBe(raw);
  });

  test("dead pid is taken over", async () => {
    await writeFile(file(), JSON.stringify({ pid: 42, port: 4317, token: "T" }));
    const r = await acquireInstance(base());
    expect(r.kind).toBe("acquired");
    expect((await read()).pid).toBe(1);
  });

  test("alive pid but failing probe is stale", async () => {
    await writeFile(file(), JSON.stringify({ pid: 42, port: 4317, token: "T" }));
    const r = await acquireInstance(base({ isAlive: () => true }));
    expect(r.kind).toBe("acquired");
  });

  test.each(["", "{", '{"pid":"x"}'])("unparsable file %j is stale", async (raw) => {
    await writeFile(file(), raw);
    expect((await acquireInstance(base())).kind).toBe("acquired");
  });

  test("starting instance polls until it has a port", async () => {
    await writeFile(file(), JSON.stringify({ pid: 42, port: null, token: "" }));
    let sleeps = 0;
    const r = await acquireInstance(
      base({
        isAlive: () => true,
        probe: async () => true,
        sleep: async () => {
          if (++sleeps === 2) {
            await writeFile(file(), JSON.stringify({ pid: 42, port: 4317, token: "T" }));
          }
        },
      }),
    );
    expect(r).toEqual({ kind: "running", port: 4317, token: "T" });
  });

  test("starting instance that never gets a port exhausts the budget", async () => {
    await writeFile(file(), JSON.stringify({ pid: 42, port: null, token: "" }));
    await expect(acquireInstance(base({ isAlive: () => true, waitMs: 100 }))).rejects.toThrow(
      /Another livespec instance is starting/,
    );
  });

  test("two concurrent acquisitions on a stale file yield one winner", async () => {
    await writeFile(file(), JSON.stringify({ pid: 42, port: 4317, token: "T" }));
    const alive = (pid: number) => pid === 1 || pid === 2;
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.min(ms, 3)));
    const shared = { isAlive: alive, probe: async () => true, sleep, waitMs: 3000 };
    const a = acquireInstance({ dir, pid: 1, ...shared });
    const b = acquireInstance({ dir, pid: 2, ...shared });
    const winner = await Promise.race([
      a.then((r) => (r.kind === "acquired" ? 1 : 0)),
      b.then((r) => (r.kind === "acquired" ? 2 : 0)),
    ]);
    expect(winner).not.toBe(0);
    const winLock = await (winner === 1 ? a : b);
    if (winLock.kind !== "acquired") throw new Error("expected acquired");
    await winLock.record(5000, "W");
    const loser = await (winner === 1 ? b : a);
    expect(loser).toEqual({ kind: "running", port: 5000, token: "W" });
    expect((await read()).pid).toBe(winner);
  });

  test("old takeover.lock is removed", async () => {
    await writeFile(file(), "");
    const lock = join(dir, "takeover.lock");
    await writeFile(lock, "x");
    const old = new Date(Date.now() - 10_000);
    await utimes(lock, old, old);
    expect((await acquireInstance(base())).kind).toBe("acquired");
    expect(await Bun.file(lock).exists()).toBe(false);
  });

  test("fresh takeover.lock makes acquisition wait", async () => {
    await writeFile(file(), "");
    await writeFile(join(dir, "takeover.lock"), "x");
    let sleeps = 0;
    await expect(
      acquireInstance(base({ waitMs: 100, sleep: async () => void sleeps++ })),
    ).rejects.toThrow(/Another livespec instance/);
    expect(sleeps).toBeGreaterThan(0);
  });
});
