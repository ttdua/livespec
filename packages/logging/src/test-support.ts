import { mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ManualClock } from "@livespec/contracts/fakes";

/** Fixed clock for deterministic `time` fields. */
export const fixedClock = () => new ManualClock(new Date("2026-01-01T00:00:00Z"));

/** Permission bits of a path, e.g. `0o600`. */
export const modeOf = async (path: string) => (await stat(path)).mode & 0o777;

/** Fresh temporary directory, removed by the caller. */
export const tempDir = (prefix: string) => mkdtemp(join(tmpdir(), prefix));
