import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { parseRecord } from "../support/helpers.ts";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  acquireInstance,
  releaseTakeoverLock,
  removeStaleLock,
} from "../../../apps/web/src/lib/server/daemon/instance.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-inst-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const file = () => join(dir, "instance.json");
const read = async () => parseRecord(await readFile(file(), "utf8"));
const unexpectedReport = (message: string) => {
  throw new Error(`unexpected report: ${message}`);
};
const base = (over: Partial<Parameters<typeof acquireInstance>[0]> = {}) => ({
  dir,
  pid: 1,
  isAlive: () => false,
  probe: async () => false,
  report: unexpectedReport,
  sleep: async () => {},
  ...over,
});

describe("acquireInstance", () => {
  test("empty dir acquires, records and releases", async () => {
    const r = await acquireInstance(base());
    if (r.kind !== "acquired") throw new Error("expected acquired");
    expect((await stat(file())).mode & 0o777).toBe(0o600);
    expect(await read()).toEqual({ pid: 1, port: null });
    await r.record(4317);
    expect(await read()).toEqual({ pid: 1, port: 4317 });
    expect((await stat(file())).mode & 0o777).toBe(0o600);
    await r.release();
    expect(await Bun.file(file()).exists()).toBe(false);
  });

  test("record replaces the file atomically (new inode, no temp files left)", async () => {
    const r = await acquireInstance(base());
    if (r.kind !== "acquired") throw new Error("expected acquired");
    const before = (await stat(file())).ino;
    await r.record(4317);
    expect((await stat(file())).ino).not.toBe(before);
    expect(await readdir(dir)).toEqual(["instance.json"]);
  });

  test("release leaves a file owned by another pid", async () => {
    const r = await acquireInstance(base());
    if (r.kind !== "acquired") throw new Error("expected acquired");
    await writeFile(file(), JSON.stringify({ pid: 9, port: 1 }));
    await r.release();
    expect((await read()).pid).toBe(9);
  });

  test("live instance with healthy probe is running", async () => {
    const raw = JSON.stringify({ pid: 42, port: 4317 });
    await writeFile(file(), raw);
    const r = await acquireInstance(base({ isAlive: () => true, probe: async () => true }));
    expect(r).toEqual({ kind: "running", port: 4317 });
    expect(await readFile(file(), "utf8")).toBe(raw);
  });

  test("older file with a token field is running", async () => {
    const raw = JSON.stringify({ pid: 42, port: 4317, token: "T" });
    await writeFile(file(), raw);
    const r = await acquireInstance(base({ isAlive: () => true, probe: async () => true }));
    expect(r).toEqual({ kind: "running", port: 4317 });
    expect(await readFile(file(), "utf8")).toBe(raw);
  });

  test("dead pid is taken over", async () => {
    await writeFile(file(), JSON.stringify({ pid: 42, port: 4317 }));
    const r = await acquireInstance(base());
    expect(r.kind).toBe("acquired");
    expect((await read()).pid).toBe(1);
  });

  test("alive pid but failing probe is stale", async () => {
    await writeFile(file(), JSON.stringify({ pid: 42, port: 4317 }));
    const r = await acquireInstance(base({ isAlive: () => true }));
    expect(r.kind).toBe("acquired");
    expect((await read()).pid).toBe(1);
  });

  test.each(["", "{", '{"pid":"x"}'])("unparsable file %j is stale", async (raw) => {
    await writeFile(file(), raw);
    expect((await acquireInstance(base())).kind).toBe("acquired");
  });

  test("starting instance polls until it has a port", async () => {
    await writeFile(file(), JSON.stringify({ pid: 42, port: null }));
    let sleeps = 0;
    const r = await acquireInstance(
      base({
        isAlive: () => true,
        probe: async () => true,
        sleep: async () => {
          if (++sleeps === 2) {
            await writeFile(file(), JSON.stringify({ pid: 42, port: 4317 }));
          }
        },
      }),
    );
    expect(r).toEqual({ kind: "running", port: 4317 });
  });

  test("starting instance that never gets a port exhausts the budget", async () => {
    await writeFile(file(), JSON.stringify({ pid: 42, port: null }));
    await expect(acquireInstance(base({ isAlive: () => true, waitMs: 100 }))).rejects.toThrow(
      /Another livespec instance is starting/,
    );
  });

  test("two concurrent acquisitions on a stale file yield one winner", async () => {
    await writeFile(file(), JSON.stringify({ pid: 42, port: 4317 }));
    const alive = (pid: number) => pid === 1 || pid === 2;
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.min(ms, 3)));
    const shared = {
      isAlive: alive,
      probe: async () => true,
      report: unexpectedReport,
      sleep,
      waitMs: 3000,
    };
    const a = acquireInstance({ dir, pid: 1, ...shared });
    const b = acquireInstance({ dir, pid: 2, ...shared });
    const winner = await Promise.race([
      a.then((r) => (r.kind === "acquired" ? 1 : 0)),
      b.then((r) => (r.kind === "acquired" ? 2 : 0)),
    ]);
    expect(winner).not.toBe(0);
    const winLock = await (winner === 1 ? a : b);
    if (winLock.kind !== "acquired") throw new Error("expected acquired");
    await winLock.record(5000);
    const loser = await (winner === 1 ? b : a);
    expect(loser).toEqual({ kind: "running", port: 5000 });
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

  test("removeStaleLock keeps a replaced lock even when its mtime is forced equal", async () => {
    const lock = join(dir, "takeover.lock");
    const when = new Date(Date.now() - 10_000);
    await writeFile(lock, "old");
    await utimes(lock, when, when);
    const judged = await stat(lock);
    // Keep the old inode alive so the new file cannot reuse it.
    const keep = join(dir, "keep");
    await rename(lock, keep);
    await writeFile(lock, "new");
    await utimes(lock, when, when);
    expect((await stat(lock)).ino).not.toBe(judged.ino);
    await removeStaleLock(lock, judged);
    expect(await readFile(lock, "utf8")).toBe("new");
  });

  test("releaseTakeoverLock removes only a lock that still holds our content", async () => {
    const lock = join(dir, "takeover.lock");
    await writeFile(lock, "1:abc");
    await releaseTakeoverLock(lock, "9:zzz", unexpectedReport);
    expect(await readFile(lock, "utf8")).toBe("1:abc");
    await releaseTakeoverLock(lock, "1:abc", unexpectedReport);
    expect(await Bun.file(lock).exists()).toBe(false);
    await releaseTakeoverLock(lock, "1:abc", unexpectedReport);
  });

  test("Takeover lock cannot be read", async () => {
    const lock = join(dir, "takeover.lock");
    await mkdir(lock);
    const lines: string[] = [];
    await releaseTakeoverLock(lock, "1:abc", (line) => lines.push(line));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toStartWith("livespec: clean-up failed: takeover lock: EISDIR");
  });

  test.skipIf(process.getuid?.() === 0)("Takeover lock cannot be removed", async () => {
    const lock = join(dir, "takeover.lock");
    await writeFile(lock, "1:abc");
    const lines: string[] = [];
    await chmod(dir, 0o500);
    try {
      await releaseTakeoverLock(lock, "1:abc", (line) => lines.push(line));
    } finally {
      await chmod(dir, 0o700);
    }
    expect(lines).toHaveLength(1);
    expect(lines[0]).toStartWith("livespec: clean-up failed: takeover lock: EACCES");
  });

  test("fresh takeover.lock makes acquisition wait", async () => {
    await writeFile(file(), "");
    await writeFile(join(dir, "takeover.lock"), "x");
    let sleeps = 0;
    const r = await acquireInstance(
      base({
        sleep: async () => {
          if (++sleeps === 2) await rm(join(dir, "takeover.lock"));
        },
      }),
    );
    expect(sleeps).toBeGreaterThanOrEqual(2);
    expect(r.kind).toBe("acquired");
    expect((await read()).pid).toBe(1);
  });

  test("budget is elapsed time from the injected clock", async () => {
    await writeFile(file(), JSON.stringify({ pid: 42, port: null }));
    let t = 0;
    await expect(
      acquireInstance(
        base({ isAlive: () => true, waitMs: 100, now: () => t, sleep: async () => void (t += 60) }),
      ),
    ).rejects.toThrow(/Another livespec instance/);
    expect(t).toBeGreaterThanOrEqual(100);
    expect(t).toBeLessThan(200);
  });

  test("removeStaleLock keeps a lock replaced after it was judged stale", async () => {
    const lock = join(dir, "takeover.lock");
    await writeFile(lock, "old");
    const old = new Date(Date.now() - 10_000);
    await utimes(lock, old, old);
    const judged = await stat(lock);
    await rm(lock);
    await writeFile(lock, "new");
    await removeStaleLock(lock, judged);
    expect(await readFile(lock, "utf8")).toBe("new");
    const again = await stat(lock);
    await removeStaleLock(lock, again);
    expect(await Bun.file(lock).exists()).toBe(false);
  });

  test("regression guard: two contenders on a stale lock and stale file, one acquires and one runs", async () => {
    await writeFile(file(), JSON.stringify({ pid: 42, port: 4317 }));
    const lock = join(dir, "takeover.lock");
    await writeFile(lock, "x");
    const old = new Date(Date.now() - 10_000);
    await utimes(lock, old, old);
    const alive = (pid: number) => pid === 1 || pid === 2;
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.min(ms, 3)));
    const shared = {
      isAlive: alive,
      probe: async () => true,
      report: unexpectedReport,
      sleep,
      waitMs: 3000,
    };
    const a = acquireInstance({ dir, pid: 1, ...shared });
    const b = acquireInstance({ dir, pid: 2, ...shared });
    const winner = await Promise.race([
      a.then((r) => (r.kind === "acquired" ? 1 : 0)),
      b.then((r) => (r.kind === "acquired" ? 2 : 0)),
    ]);
    const winLock = await (winner === 1 ? a : b);
    if (winLock.kind !== "acquired") throw new Error("expected acquired");
    await winLock.record(5000);
    expect(await (winner === 1 ? b : a)).toEqual({ kind: "running", port: 5000 });
    expect((await read()).pid).toBe(winner);
  });
});
