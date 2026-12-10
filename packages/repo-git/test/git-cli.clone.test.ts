import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { CloneProgress } from "@livespec/contracts";
import type { CommandRunner } from "../src/index.ts";
import { bunCommandRunner } from "../src/git-cli/runner.ts";
import { recordingCommandRunner } from "../src/testing.ts";
import { cliSubject } from "./support/subject.ts";
import { cleanupTemp } from "./support/temp.ts";

afterAll(cleanupTemp);

const OK = { code: 0, stdout: "git version 2.45.0\n", stderr: "", timedOut: false };

type Script = (args: readonly string[], opts: Parameters<CommandRunner>[1]) => Promise<unknown>;

/** Fake runner: answers `--version`, delegates clone to `script`, records args. */
function fakeRunner(script: Script): CommandRunner & { readonly calls: (readonly string[])[] } {
  const calls: (readonly string[])[] = [];
  const runner: CommandRunner = async (args, opts) => {
    if (args[0] === "--version") return OK;
    calls.push(args);
    return (await script(args, opts)) as Awaited<ReturnType<CommandRunner>>;
  };
  return Object.assign(runner, { calls });
}

const done = { code: 0, stdout: "", stderr: "", timedOut: false };
const target = (args: readonly string[]) => args.at(-1) as string;

function setup(script: Script) {
  const runner = fakeRunner(script);
  const s = cliSubject({ runner });
  return { s, runner, dir: join(s.workDir, "c") };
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

  test("does not forward raw stderr and keeps the token out", async () => {
    const { s, runner, dir } = setup(async (_a, opts) => {
      opts.onStderr?.("warning: secret-token leaked? Resolving deltas: 50%\n");
      opts.onStderr?.("Receiving objects: 10% (1/10)\n");
      return done;
    });
    const reports: CloneProgress[] = [];
    await s.git.clone(
      s.remoteUrl,
      dir,
      { username: "u", token: "secret-token" },
      {
        onProgress: (p) => reports.push(p),
      },
    );
    expect(JSON.stringify(reports)).not.toContain("secret-token");
    expect(runner.calls.flat().join(" ")).not.toContain("secret-token");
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

  test("an already aborted signal never spawns", async () => {
    const { s, runner, dir } = setup(async () => done);
    const result = await s.git.clone(s.remoteUrl, dir, undefined, { signal: AbortSignal.abort() });
    expect(!result.ok && result.error.details?.cancelled).toBe(true);
    expect(runner.calls).toEqual([]);
    expect(existsSync(dir)).toBe(false);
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
    const slow: CommandRunner = (args, opts) =>
      bunCommandRunner(
        args[0] === "clone"
          ? ["clone", "--upload-pack", `sleep ${marker}`, ...args.slice(1)]
          : args,
        opts,
      );
    const recording = recordingCommandRunner(slow);
    const s = cliSubject({ runner: recording });
    const dir = join(s.workDir, "a");
    const controller = new AbortController();
    const pending = s.git.clone(s.remoteUrl, dir, undefined, { signal: controller.signal });
    for (let i = 0; i < 100 && !existsSync(dir); i++) await Bun.sleep(20);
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
