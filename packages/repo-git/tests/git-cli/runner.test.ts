import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { bunCommandRunner, type CommandRunner } from "../../src/git-cli/runner.ts";
import { cleanupTemp, isolatedGitEnv, makeTemp } from "../support/temp.ts";

let home = "";
beforeAll(() => {
  home = makeTemp();
});
afterAll(cleanupTemp);

/** `bunCommandRunner` in an empty home, apart from the git configuration of the machine. */
const run: CommandRunner = (args, opts) =>
  bunCommandRunner(args, { cwd: home, ...opts, env: { ...isolatedGitEnv(home), ...opts.env } });

describe("bunCommandRunner", () => {
  test("runs git and captures output", async () => {
    const result = await bunCommandRunner(["--version"], { env: {}, timeoutMs: 5000 });
    expect(result.code).toBe(0);
    expect(result.stdout.startsWith("git version")).toBe(true);
    expect(result.timedOut).toBe(false);
  });

  test("passes the given environment to git", async () => {
    const result = await run(["var", "GIT_AUTHOR_IDENT"], {
      env: { GIT_AUTHOR_NAME: "Zed", GIT_AUTHOR_EMAIL: "z@example.com" },
      timeoutMs: 5000,
    });
    expect(result.stdout).toContain("Zed <z@example.com>");
  });

  test("turns core.fsmonitor off after the caller's own config entries", async () => {
    const env = {
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: "core.fsmonitor",
      GIT_CONFIG_VALUE_0: "/planted",
      GIT_CONFIG_KEY_1: "livespec.kept",
      GIT_CONFIG_VALUE_1: "yes",
    };
    const get = (key: string) => run(["config", "--get", key], { env, timeoutMs: 5000 });
    expect((await get("livespec.kept")).stdout).toBe("yes\n");
    expect((await get("core.fsmonitor")).stdout).toBe("\n");
  });

  test("turns hooks and templates off after the caller's own config entries", async () => {
    const env = {
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: "core.hooksPath",
      GIT_CONFIG_VALUE_0: "/planted",
      GIT_CONFIG_KEY_1: "init.templateDir",
      GIT_CONFIG_VALUE_1: "/planted",
    };
    const get = async (key: string, hooksPath?: string) => {
      const opts = { env, timeoutMs: 5000, ...(hooksPath === undefined ? {} : { hooksPath }) };
      return (await run(["config", "--get", key], opts)).stdout;
    };
    expect(await get("core.hooksPath")).toBe("/dev/null\n");
    expect(await get("init.templateDir")).toBe("\n");
    expect(await get("core.hooksPath", "/project/hooks")).toBe("/project/hooks\n");
  });

  test.each(["core.useReplaceRefs", "core.commitGraph"])(
    "turns %s off after the caller's own config entries",
    async (key) => {
      const env = {
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: key,
        GIT_CONFIG_VALUE_0: "true",
      };
      const result = await run(["config", "--get", key], { env, timeoutMs: 5000 });
      expect(result.stdout).toBe("false\n");
    },
  );

  test("switches the configured hooks of every event off after the caller's entries", async () => {
    const events = (
      "applypatch-msg pre-applypatch post-applypatch pre-commit pre-merge-commit " +
      "prepare-commit-msg commit-msg post-commit pre-rebase post-checkout post-merge pre-push " +
      "pre-receive update proc-receive post-receive post-update reference-transaction " +
      "push-to-checkout pre-auto-gc post-rewrite sendemail-validate fsmonitor-watchman " +
      "p4-changelist p4-prepare-changelist p4-post-changelist p4-pre-submit post-index-change"
    ).split(" ");
    const env = {
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "hook.pre-commit.enabled",
      GIT_CONFIG_VALUE_0: "true",
    };
    const result = await run(["config", "--get-regexp", "^hook\\."], {
      env,
      timeoutMs: 5000,
      hooksPath: "/project/hooks",
    });
    const effective = new Map<string, string>();
    for (const line of result.stdout.trim().split("\n")) {
      const [key = "", value = ""] = line.split(" ");
      effective.set(key, value);
    }
    expect(Object.fromEntries(effective)).toEqual(
      Object.fromEntries(events.map((event) => [`hook.${event}.enabled`, "false"])),
    );
  });

  test("children see an allow-listed environment only", async () => {
    process.env.LIVESPEC_SENTINEL = "leak";
    try {
      const result = await run(["-c", "alias.e=!env", "e"], {
        env: { EXTRA: "1" },
        timeoutMs: 5000,
      });
      expect(result.stdout).not.toContain("LIVESPEC_SENTINEL");
      expect(result.stdout).toContain("PATH=");
      expect(result.stdout).toContain("EXTRA=1");
    } finally {
      delete process.env.LIVESPEC_SENTINEL;
    }
  });

  test("kills a command that exceeds the timeout", async () => {
    const result = await run(["-c", "alias.slow=!sleep 5", "slow"], {
      env: {},
      timeoutMs: 100,
    });
    expect(result.timedOut).toBe(true);
  });

  test("returns promptly although a child keeps the pipes open", async () => {
    const started = performance.now();
    const result = await run(["-c", "alias.slow=!sleep 5", "slow"], {
      env: {},
      timeoutMs: 100,
    });
    expect(result.timedOut).toBe(true);
    expect(performance.now() - started).toBeLessThan(4000);
  });
});

describe("bunCommandRunner abort and stderr", () => {
  test("abort kills a never-ending command and reports aborted", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    const started = performance.now();
    const result = await run(["-c", "alias.slow=!sleep 5", "slow"], {
      env: {},
      timeoutMs: 30_000,
      signal: controller.signal,
    });
    expect(result.aborted).toBe(true);
    expect(result.timedOut).toBe(false);
    expect(performance.now() - started).toBeLessThan(4000);
  });

  test("abort also stops helper processes that git started", async () => {
    const marker = `71.${Date.now() % 100000}`;
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 250);
    // `git clone --upload-pack` runs the helper as a plain child of git, which git does not reap
    // when it is killed; `exec` drops the shell and the trailing `#` swallows the appended path.
    const result = await run(
      ["clone", "--upload-pack", `exec sleep ${marker} #`, "file:///nonexistent/x.git", "x"],
      { env: {}, timeoutMs: 30_000, signal: controller.signal, cwd: tmpdir() },
    );
    expect(result.aborted).toBe(true);
    await Bun.sleep(150);
    const left = Bun.spawnSync(["pgrep", "-f", `sleep ${marker}`]);
    expect(left.stdout.toString().trim()).toBe("");
  });

  test("abort escalates to SIGKILL when SIGTERM is ignored", async () => {
    // The marker makes the ignoring process findable; it only disappears if SIGKILL was sent,
    // because the shell and its `sleep` both ignore SIGTERM.
    const marker = `73.${Date.now() % 100000}`;
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 250);
    const started = performance.now();
    const result = await run(["-c", `alias.slow=!trap '' TERM; exec sleep ${marker}`, "slow"], {
      env: {},
      timeoutMs: 30_000,
      signal: controller.signal,
    });
    expect(result.aborted).toBe(true);
    expect(performance.now() - started).toBeLessThan(4000);
    await Bun.sleep(150);
    const left = Bun.spawnSync(["pgrep", "-f", `sleep ${marker}`]);
    expect(left.stdout.toString().trim()).toBe("");
  });

  test("an already aborted signal does not spawn", async () => {
    const result = await run(["--version"], {
      env: {},
      timeoutMs: 5000,
      signal: AbortSignal.abort(),
    });
    expect(result.aborted).toBe(true);
    expect(result.stdout).toBe("");
  });

  test("onStderr receives chunks while stderr is still returned", async () => {
    const chunks: string[] = [];
    const result = await run(["-c", "alias.say=!echo hello >&2", "say"], {
      env: {},
      timeoutMs: 5000,
      onStderr: (c) => chunks.push(c),
    });
    expect(chunks.join("")).toBe("hello\n");
    expect(result.stderr).toBe("hello\n");
  });
});

describe("bunCommandRunner timeout versus abort", () => {
  test("an abort during the timeout kill grace is still a timeout", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 250);
    const result = await run(["-c", "alias.slow=!trap '' TERM; sleep 5", "slow"], {
      env: {},
      timeoutMs: 100,
      signal: controller.signal,
    });
    expect(result.timedOut).toBe(true);
    expect(result.aborted).toBeFalsy();
  });

  test("onSpawn fires once the process exists, not for a pre-aborted signal", async () => {
    let spawned = 0;
    await run(["--version"], { env: {}, timeoutMs: 5000, onSpawn: () => spawned++ });
    expect(spawned).toBe(1);
    await run(["--version"], {
      env: {},
      timeoutMs: 5000,
      signal: AbortSignal.abort(),
      onSpawn: () => spawned++,
    });
    expect(spawned).toBe(1);
  });
});
