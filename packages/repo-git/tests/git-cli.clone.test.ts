import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CloneProgress } from "@livespec/contracts";
import type { CommandRunner } from "../src/index.ts";
import { bunCommandRunner } from "../src/git-cli/runner.ts";
import { recordingCommandRunner } from "./testing.ts";
import { recordingLogger } from "./support/recording.ts";
import { cliSubject } from "./support/subject.ts";
import { cleanupTemp } from "./support/temp.ts";

afterAll(cleanupTemp);

const OK = { code: 0, stdout: "git version 2.45.0\n", stderr: "", timedOut: false };

type Script = (
  args: readonly string[],
  opts: Parameters<CommandRunner>[1],
) => ReturnType<CommandRunner>;

/** Fake runner: answers `--version`, delegates clone to `script`, records args. */
function fakeRunner(script: Script): CommandRunner & { readonly calls: (readonly string[])[] } {
  const calls: (readonly string[])[] = [];
  const runner: CommandRunner = async (args, opts) => {
    if (args[0] === "--version") return OK;
    calls.push(args);
    opts.onSpawn?.();
    return script(args, opts);
  };
  return Object.assign(runner, { calls });
}

const done = { code: 0, stdout: "", stderr: "", timedOut: false };
const target = (args: readonly string[]) => args.at(-1) ?? "";

function setup(script: Script) {
  const runner = fakeRunner(script);
  const logger = recordingLogger();
  const s = cliSubject({ runner, logger });
  return { s, runner, logger, dir: join(s.workDir, "c") };
}

/** Never-ending clone: creates the target and `.git`, resolves when aborted. */
const hang: Script = async (args, opts) => {
  mkdirSync(join(target(args), ".git"), { recursive: true });
  await new Promise<void>((r) => opts.signal?.addEventListener("abort", () => r()));
  return { code: null, stdout: "", stderr: "", timedOut: false, aborted: true };
};

describe("GitCli.clone progress", () => {
  test("--progress only with onProgress", async () => {
    const a = setup(async () => done);
    await a.s.git.clone(a.s.remoteUrl, a.dir);
    expect(a.runner.calls[0]).not.toContain("--progress");
    const b = setup(async () => done);
    await b.s.git.clone(b.s.remoteUrl, b.dir, undefined, { onProgress: () => {} });
    expect(b.runner.calls[0]).toContain("--progress");
  });

  test("parses chunks split inside a line", async () => {
    const { s, dir } = setup(async (_a, opts) => {
      opts.onStderr?.("Receiving objects:  45% (9/20)\rReceiving obj");
      opts.onStderr?.("ects: 100% (20/20)\r\nResolving deltas: 100% (3/3), done.\n");
      return done;
    });
    const reports: CloneProgress[] = [];
    await s.git.clone(s.remoteUrl, dir, undefined, { onProgress: (p) => reports.push(p) });
    expect(reports).toEqual([
      { phase: "receiving", percent: 45 },
      { phase: "receiving", percent: 100 },
      { phase: "resolving", percent: 100 },
    ]);
  });

  test("reports resolving 100 itself when git did not", async () => {
    const { s, dir } = setup(async (_a, opts) => {
      opts.onStderr?.("Receiving objects: 100% (2/2), done.\n");
      return done;
    });
    const reports: CloneProgress[] = [];
    await s.git.clone(s.remoteUrl, dir, undefined, { onProgress: (p) => reports.push(p) });
    expect(reports.at(-1)).toEqual({ phase: "resolving", percent: 100 });
  });

  test("raw stderr and the token never reach the reports", async () => {
    const { s, runner, dir } = setup(async (_a, opts) => {
      opts.onStderr?.("fatal: auth failed for u:secret-token@host\n");
      opts.onStderr?.("Receiving objects: 10% (1/10) secret-token\n");
      return done;
    });
    const reports: CloneProgress[] = [];
    await s.git.clone(
      s.remoteUrl,
      dir,
      { username: "u", token: "secret-token" },
      { onProgress: (p) => reports.push(p) },
    );
    expect(reports).toEqual([
      { phase: "receiving", percent: 10 },
      { phase: "resolving", percent: 100 },
    ]);
    expect(JSON.stringify(reports)).not.toContain("secret-token");
    expect(runner.calls.flat().join(" ")).not.toContain("secret-token");
  });

  test("an unterminated final fragment is parsed once when the process ends", async () => {
    const { s, dir } = setup(async (_a, opts) => {
      opts.onStderr?.("Receiving objects: 100% (20/20)");
      return done;
    });
    const reports: CloneProgress[] = [];
    await s.git.clone(s.remoteUrl, dir, undefined, { onProgress: (p) => reports.push(p) });
    expect(reports).toEqual([
      { phase: "receiving", percent: 100 },
      { phase: "resolving", percent: 100 },
    ]);
  });

  test("nothing is reported after clone returned", async () => {
    let late: ((chunk: string) => void) | undefined;
    const { s, dir } = setup(async (_a, opts) => {
      late = opts.onStderr;
      return done;
    });
    const reports: CloneProgress[] = [];
    await s.git.clone(s.remoteUrl, dir, undefined, { onProgress: (p) => reports.push(p) });
    const before = reports.length;
    late?.("Receiving objects: 50% (1/2)\n");
    expect(reports.length).toBe(before);
  });

  test("a throwing onProgress does not break the clone", async () => {
    const { s, logger, dir } = setup(async (_a, opts) => {
      opts.onStderr?.("Receiving objects: 10% (1/10)\nReceiving objects: 20% (2/10)\n");
      return done;
    });
    let calls = 0;
    const result = await s.git.clone(s.remoteUrl, dir, undefined, {
      onProgress: () => {
        calls++;
        throw new Error("consumer bug");
      },
    });
    expect(result.ok).toBe(true);
    expect(calls).toBeGreaterThanOrEqual(3);
    expect(logger.entries).toEqual([
      { level: "warn", msg: "clone progress consumer failed", fields: { error: "Error" } },
    ]);
    expect(JSON.stringify(logger.entries)).not.toContain("consumer bug");
  });

  test("failure without progress does not force a final report", async () => {
    const { s, dir } = setup(async () => ({ ...done, code: 128, stderr: "fatal: nope" }));
    const reports: CloneProgress[] = [];
    const result = await s.git.clone(s.remoteUrl, dir, undefined, {
      onProgress: (p) => reports.push(p),
    });
    expect(result.ok).toBe(false);
    expect(reports).toEqual([]);
  });
});

describe("GitCli.clone cancel", () => {
  test("removes a directory the call created", async () => {
    const { s, dir } = setup(hang);
    const controller = new AbortController();
    const pending = s.git.clone(s.remoteUrl, dir, undefined, { signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    const result = await pending;
    expect(!result.ok && result.error.details?.cancelled).toBe(true);
    expect(existsSync(dir)).toBe(false);
  });

  test("keeps a pre-existing empty directory but empties it, including .git", async () => {
    const { s, dir } = setup(hang);
    mkdirSync(dir);
    const controller = new AbortController();
    const pending = s.git.clone(s.remoteUrl, dir, undefined, { signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    await pending;
    expect(existsSync(dir)).toBe(true);
    expect(readdirSync(dir)).toEqual([]);
  });

  test("retries removal while an orphan still writes", async () => {
    let late: Promise<void> = Promise.resolve();
    const { s, dir } = setup(async (args, opts) => {
      const result = await hang(args, opts);
      late = new Promise((r) =>
        setTimeout(() => {
          mkdirSync(join(target(args), ".git", "late"), { recursive: true });
          r();
        }, 30),
      );
      return result;
    });
    const controller = new AbortController();
    const pending = s.git.clone(s.remoteUrl, dir, undefined, { signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    await pending;
    await late;
    await Bun.sleep(300);
    expect(existsSync(dir)).toBe(false);
  });

  test("never deletes the contents of a pre-existing non-empty directory", async () => {
    const { s, dir } = setup(hang);
    mkdirSync(join(dir, "keep"), { recursive: true });
    await Bun.write(join(dir, "keep", "a.txt"), "mine");
    await Bun.write(join(dir, "b.txt"), "mine too");
    const controller = new AbortController();
    const pending = s.git.clone(s.remoteUrl, dir, undefined, { signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    await pending;
    expect(await Bun.file(join(dir, "keep", "a.txt")).text()).toBe("mine");
    expect(await Bun.file(join(dir, "b.txt")).text()).toBe("mine too");
  });

  test("skips cleanup when git was never spawned", async () => {
    const { s, dir } = setup(async () => done);
    mkdirSync(dir);
    await Bun.write(join(dir, "x.txt"), "x");
    const result = await s.git.clone(s.remoteUrl, dir, undefined, { signal: AbortSignal.abort() });
    expect(!result.ok && result.error.details?.cancelled).toBe(true);
    expect(await Bun.file(join(dir, "x.txt")).text()).toBe("x");
  });

  test("an already aborted signal never spawns", async () => {
    const { s, runner, dir } = setup(async () => done);
    const result = await s.git.clone(s.remoteUrl, dir, undefined, { signal: AbortSignal.abort() });
    expect(!result.ok && result.error.details?.cancelled).toBe(true);
    expect(runner.calls).toEqual([]);
    expect(existsSync(dir)).toBe(false);
  });
});

describe("GitCli.clone clean-up that fails", () => {
  const asRoot = process.getuid?.() === 0;
  const warning = {
    level: "warn",
    msg: "clone clean-up failed",
    fields: { code: expect.any(String), error: "Error" },
  } as const;

  /** Leaves a file in the target and takes away the right to remove it. */
  const lock = (dir: string) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "partial"), "x");
    chmodSync(dir, 0o500);
  };

  /** A clone that runs `prepare` on the target and ends only when aborted; `ready` says when. */
  const heldClone = (prepare: (dir: string) => void) => {
    const ready = Promise.withResolvers<void>();
    const script: Script = async (args, opts) => {
      prepare(target(args));
      const aborted = new Promise<void>((r) => opts.signal?.addEventListener("abort", () => r()));
      ready.resolve();
      await aborted;
      return { code: null, stdout: "", stderr: "", timedOut: false, aborted: true };
    };
    return { script, ready: ready.promise };
  };

  const cancelWhenReady = async ({ s, dir }: ReturnType<typeof setup>, ready: Promise<void>) => {
    const controller = new AbortController();
    const pending = s.git.clone(s.remoteUrl, dir, undefined, { signal: controller.signal });
    await ready;
    controller.abort();
    return pending;
  };

  test.skipIf(asRoot)("a cancelled clone stays cancelled", async () => {
    const held = heldClone(lock);
    const run = setup(held.script);
    try {
      const result = await cancelWhenReady(run, held.ready);
      expect(!result.ok && result.error.code).toBe("failed");
      expect(!result.ok && result.error.details?.cancelled).toBe(true);
      expect(run.logger.entries).toEqual([warning]);
      expect(JSON.stringify(run.logger.entries)).not.toContain(run.s.workDir);
    } finally {
      chmodSync(run.dir, 0o700);
    }
  });

  test.skipIf(asRoot)("an empty folder that cannot be read after a cancel is logged", async () => {
    const held = heldClone((dir) => chmodSync(dir, 0o000));
    const run = setup(held.script);
    mkdirSync(run.dir);
    try {
      const result = await cancelWhenReady(run, held.ready);
      expect(!result.ok && result.error.code).toBe("failed");
      expect(!result.ok && result.error.details?.cancelled).toBe(true);
      expect(run.logger.entries).toEqual([
        { ...warning, fields: { code: "EACCES", error: "Error" } },
      ]);
    } finally {
      chmodSync(run.dir, 0o700);
    }
  });

  test.skipIf(asRoot)("a failed clone keeps its own error", async () => {
    const { s, logger, dir } = setup(async (args) => {
      lock(target(args));
      return { ...done, code: 128, stderr: "fatal: nope" };
    });
    try {
      const result = await s.git.clone(s.remoteUrl, dir);
      expect(!result.ok && result.error.message).toContain("nope");
      expect(logger.entries).toEqual([warning]);
      expect(JSON.stringify(logger.entries)).not.toContain(s.workDir);
    } finally {
      chmodSync(dir, 0o700);
    }
  });
});

describe("GitCli.clone with real git", () => {
  test("reports valid ordered progress", async () => {
    const reports: CloneProgress[] = [];
    const s = cliSubject();
    const dir = join(s.workDir, "p");
    const result = await s.git.clone(s.remoteUrl, dir, undefined, {
      onProgress: (p) => reports.push(p),
    });
    expect(result.ok).toBe(true);
    expect(reports.at(-1)).toEqual({ phase: "resolving", percent: 100 });
    const seen = new Map<string, number>();
    for (const p of reports) {
      expect(p.percent).toBeGreaterThanOrEqual(seen.get(p.phase) ?? 0);
      seen.set(p.phase, p.percent);
    }
  });

  test("abort during a hanging clone leaves no directory and no child", async () => {
    const marker = `31.${Date.now() % 100000}`;
    // git appends the repository path to the upload-pack command; the trailing `#` turns it into a
    // shell comment, so `sleep` hangs instead of failing on an invalid interval. `exec` makes `sleep`
    // a direct child of git (as `git-remote-https` or `ssh` are in real use), which git terminates.
    const slow: CommandRunner = (args, opts) =>
      bunCommandRunner(
        args[0] === "clone"
          ? ["clone", "--upload-pack", `exec sleep ${marker} #`, ...args.slice(1)]
          : args,
        opts,
      );
    const recording = recordingCommandRunner(slow);
    const s = cliSubject({ runner: recording });
    const dir = join(s.workDir, "a");
    const controller = new AbortController();
    const pending = s.git.clone(s.remoteUrl, dir, undefined, { signal: controller.signal });
    for (let i = 0; i < 100 && !existsSync(dir); i++) await Bun.sleep(20);
    // The clone must really hang: a fast failure would make the rest of the test vacuous.
    let settled = false;
    void pending.then(() => (settled = true));
    await Bun.sleep(300);
    expect(settled).toBe(false);
    expect(existsSync(dir)).toBe(true);
    controller.abort();
    const result = await pending;
    expect(!result.ok && result.error.details?.cancelled).toBe(true);
    expect(existsSync(dir)).toBe(false);
    await Bun.sleep(200);
    const ps = Bun.spawnSync(["pgrep", "-f", `sleep ${marker}`]);
    expect(ps.stdout.toString().trim()).toBe("");
  });
});
