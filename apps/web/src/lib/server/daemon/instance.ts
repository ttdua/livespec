import { isRecord } from "@livespec/contracts";
import { randomBytes } from "node:crypto";
import { open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import type { Stats } from "node:fs";
import { join } from "node:path";
import { closeAfterFailure } from "../composition/close-after-failure.ts";

const POLL_MS = 25;
const STALE_LOCK_MS = 5000;
const DEFAULT_WAIT_MS = 5000;

export type InstanceResult =
  | {
      kind: "acquired";
      record(port: number): Promise<void>;
      release(): Promise<void>;
    }
  | { kind: "running"; port: number };

export type InstanceDeps = {
  dir: string;
  pid: number;
  isAlive: (pid: number) => boolean;
  probe: (port: number) => Promise<boolean>;
  /** Receives one line when the takeover lock cannot be released; the launch goes on. */
  report: (message: string) => void;
  waitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

type InstanceRecord = { pid: number; port: number | null };
type Verdict =
  | { kind: "stale"; raw: string }
  | { kind: "starting" }
  | { kind: "running"; port: number }
  | { kind: "gone" };

const isCode = (error: unknown, code: string): boolean => isRecord(error) && error.code === code;

/** The text of `path`, or null when it is absent; any other failure rejects. */
const readIfPresent = async (path: string): Promise<string | null> => {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isCode(error, "ENOENT")) return null;
    throw error;
  }
};

const parseRecord = (raw: string): InstanceRecord | null => {
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value)) return null;
    const { pid, port } = value;
    if (typeof pid !== "number") return null;
    if (port !== null && typeof port !== "number") return null;
    return { pid, port };
  } catch {
    return null;
  }
};

/** Creates `path` exclusively (mode 0600); false when it already exists. */
const createExclusive = async (path: string, content: string): Promise<boolean> => {
  try {
    const handle = await open(path, "wx", 0o600);
    try {
      await handle.writeFile(content);
    } catch (error) {
      await handle.close();
      await rm(path, { force: true });
      throw error;
    }
    await handle.close();
    return true;
  } catch (error) {
    if (isCode(error, "EEXIST")) return false;
    throw error;
  }
};

const classify = async (file: string, deps: InstanceDeps): Promise<Verdict> => {
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch (error) {
    if (isCode(error, "ENOENT")) return { kind: "gone" };
    throw error;
  }
  const record = parseRecord(raw);
  if (record === null || !deps.isAlive(record.pid)) return { kind: "stale", raw };
  if (record.port === null) return { kind: "starting" };
  if (await deps.probe(record.port)) {
    return { kind: "running", port: record.port };
  }
  return { kind: "stale", raw };
};

/**
 * Removes `lock` only if it is still the exact file that was judged stale.
 * Accepted residual: POSIX has no compare-and-unlink, so a replacement landing
 * between the re-stat and the unlink can still be removed (see design Risks).
 * @internal exported for tests
 */
export const removeStaleLock = async (lock: string, judged: Stats): Promise<void> => {
  try {
    const current = await stat(lock);
    if (current.ino === judged.ino && current.mtimeMs === judged.mtimeMs) {
      await rm(lock, { force: true });
    }
  } catch (error) {
    if (!isCode(error, "ENOENT")) throw error;
  }
};

const reapStaleLock = async (lock: string, nowMs: number): Promise<void> => {
  try {
    const judged = await stat(lock);
    if (nowMs - judged.mtimeMs > STALE_LOCK_MS) await removeStaleLock(lock, judged);
  } catch (error) {
    if (!isCode(error, "ENOENT")) throw error;
  }
};

/**
 * Releases our takeover lock only while it still holds our content (same
 * accepted read-then-rm window as `removeStaleLock`). A lock that cannot be read
 * or removed is reported in one line; the promise never rejects.
 * @internal exported for tests
 */
export const releaseTakeoverLock = async (
  lock: string,
  owner: string,
  report: (message: string) => void,
): Promise<void> => {
  await closeAfterFailure(report, [
    {
      name: "takeover lock",
      run: async () => {
        if ((await readIfPresent(lock)) === owner) await rm(lock, { force: true });
      },
    },
  ]);
};

/** Replaces the stale instance file; false when the attempt must restart. */
const takeOver = async (
  { dir, pid, report }: InstanceDeps,
  staleRaw: string,
  content: string,
  nowMs: number,
): Promise<boolean> => {
  const file = join(dir, "instance.json");
  const lock = join(dir, "takeover.lock");
  const owner = `${pid}:${randomBytes(8).toString("hex")}`;
  if (!(await createExclusive(lock, owner))) {
    await reapStaleLock(lock, nowMs);
    return false;
  }
  try {
    let current: string;
    try {
      current = await readFile(file, "utf8");
    } catch (error) {
      if (!isCode(error, "ENOENT")) throw error;
      return await createExclusive(file, content);
    }
    if (current !== staleRaw) return false;
    await rm(file, { force: true });
    return await createExclusive(file, content);
  } finally {
    await releaseTakeoverLock(lock, owner, report);
  }
};

const makeLock = (file: string, pid: number): InstanceResult => ({
  kind: "acquired",
  async record(port) {
    const temp = `${file}.${pid}.${randomBytes(6).toString("hex")}.tmp`;
    try {
      await writeFile(temp, JSON.stringify({ pid, port }), { mode: 0o600, flag: "wx" });
      await rename(temp, file);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  },
  async release() {
    const raw = await readIfPresent(file);
    if (raw !== null && parseRecord(raw)?.pid === pid) await rm(file, { force: true });
  },
});

export const acquireInstance = async (deps: InstanceDeps): Promise<InstanceResult> => {
  const budget = deps.waitMs ?? DEFAULT_WAIT_MS;
  const sleep = deps.sleep ?? ((ms: number) => Bun.sleep(ms));
  const file = join(deps.dir, "instance.json");
  const fresh = JSON.stringify({ pid: deps.pid, port: null });
  const now = deps.now ?? Date.now;
  const started = now();
  const wait = async (): Promise<boolean> => {
    if (now() - started >= budget) return false;
    await sleep(POLL_MS);
    return true;
  };

  for (;;) {
    if (await createExclusive(file, fresh)) return makeLock(file, deps.pid);
    const verdict = await classify(file, deps);
    if (verdict.kind === "running") return verdict;
    if (verdict.kind === "stale") {
      if (await takeOver(deps, verdict.raw, fresh, now())) return makeLock(file, deps.pid);
    }
    if (!(await wait())) {
      throw new Error(`Another livespec instance is starting or holds the lock in ${deps.dir}`);
    }
  }
};
