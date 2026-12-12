import { describe, expect, test } from "bun:test";
import {
  createRegistry,
  createShutdown,
  type ShutdownDeps,
} from "../../../apps/web/src/lib/server/daemon/shutdown";

const events: NodeJS.EventEmitter = process;

function setup(overrides: Partial<ShutdownDeps> = {}) {
  const log: string[] = [];
  const codes: number[] = [];
  const hooks = createRegistry();
  const deps: ShutdownDeps = {
    server: {
      stop: async () => {
        log.push("server.stop");
      },
    },
    hooks,
    cleanup: async () => {
      log.push("cleanup");
    },
    exit: (code) => codes.push(code),
    log: (message) => log.push(`log:${message}`),
    ...overrides,
  };
  return { deps, hooks, log, codes, shutdown: createShutdown(deps) };
}

function addTimedHooks(hooks: ReturnType<typeof createRegistry>, log: string[]) {
  for (const name of ["a", "b", "c"]) {
    hooks.add(name, async () => {
      log.push(`start:${name}`);
      await Bun.sleep(5);
      log.push(`end:${name}`);
    });
  }
}

describe("shutdown registry", () => {
  test.each(["SIGTERM", "SIGINT"] as const)(
    "%s runs hooks in order after the server stops",
    async (reason) => {
      const { hooks, log, codes, shutdown } = setup();
      addTimedHooks(hooks, log);

      await shutdown(reason);

      expect(log.filter((entry) => !entry.startsWith("log:"))).toEqual([
        "server.stop",
        "start:a",
        "end:a",
        "start:b",
        "end:b",
        "start:c",
        "end:c",
        "cleanup",
      ]);
      expect(codes).toEqual([0]);
    },
  );

  test("a failing hook is logged, and the next hook still runs", async () => {
    const { hooks, log, codes, shutdown } = setup();
    hooks.add("a", () => {
      log.push("ran:a");
    });
    hooks.add("b", () => {
      throw new Error("boom");
    });
    hooks.add("c", () => {
      log.push("ran:c");
    });

    await shutdown("SIGTERM");

    expect(log.some((entry) => entry.startsWith("log:") && entry.includes('"b"'))).toBe(true);
    expect(log).toContain("ran:c");
    expect(codes).toEqual([0]);
  });

  test("sveltekit:shutdown is emitted once with the reason, after the hooks", async () => {
    const { hooks, log, shutdown } = setup();
    hooks.add("a", () => {
      log.push("hook:a");
    });
    const listener = (reason: unknown) => log.push(`emit:${String(reason)}`);
    events.on("sveltekit:shutdown", listener);

    try {
      await shutdown("SIGINT");
    } finally {
      events.off("sveltekit:shutdown", listener);
    }

    expect(log.filter((entry) => entry.startsWith("emit:"))).toEqual(["emit:SIGINT"]);
    expect(log.indexOf("emit:SIGINT")).toBeGreaterThan(log.indexOf("hook:a"));
    expect(log.indexOf("cleanup")).toBeGreaterThan(log.indexOf("emit:SIGINT"));
  });

  test("container is disposed after the hooks", async () => {
    const { hooks, log, shutdown } = setup({
      dispose: async () => {
        log.push("dispose");
      },
    });
    addTimedHooks(hooks, log);
    const listener = () => log.push("emit");
    events.on("sveltekit:shutdown", listener);

    try {
      await shutdown("SIGTERM");
    } finally {
      events.off("sveltekit:shutdown", listener);
    }

    expect(log.slice(-4)).toEqual(["end:c", "dispose", "emit", "cleanup"]);
  });

  test("a failing disposal does not stop shutdown", async () => {
    const { log, codes, shutdown } = setup({
      dispose: async () => {
        throw new Error("dispose boom");
      },
    });
    const listener = () => log.push("emit");
    events.on("sveltekit:shutdown", listener);

    try {
      await shutdown("SIGTERM");
    } finally {
      events.off("sveltekit:shutdown", listener);
    }

    expect(log.some((entry) => entry.startsWith("log:") && entry.includes("dispose boom"))).toBe(
      true,
    );
    expect(log).toContain("emit");
    expect(log).toContain("cleanup");
    expect(codes).toEqual([0]);
  });

  test("a second call while a hook never resolves exits 1 at once", async () => {
    const { hooks, codes, shutdown } = setup();
    hooks.add("a", () => new Promise<void>(() => {}));

    void shutdown("SIGINT");
    await Bun.sleep(5);
    await shutdown("SIGTERM");

    expect(codes).toEqual([1]);
  });

  test("registering a hook after shutdown began throws and the hook never runs", async () => {
    const { hooks, log, codes, shutdown } = setup();

    const done = shutdown("SIGTERM");
    let thrown: unknown;
    try {
      hooks.add("late", () => {
        log.push("ran:late");
      });
    } catch (error) {
      thrown = error;
    }
    await done;

    expect(thrown).toBeInstanceOf(Error);
    expect(log).not.toContain("ran:late");
    expect(codes).toEqual([0]);
  });

  test("a server stop that rejects is logged, and hooks, cleanup and exit 0 still run", async () => {
    const { hooks, log, codes, shutdown } = setup({
      server: {
        stop: async () => {
          throw new Error("socket busy");
        },
      },
    });
    hooks.add("store", () => {
      log.push("ran:store");
    });

    await shutdown("SIGTERM");

    expect(log.some((entry) => entry.startsWith("log:") && entry.includes("socket busy"))).toBe(
      true,
    );
    expect(log).toContain("ran:store");
    expect(log).toContain("cleanup");
    expect(codes).toEqual([0]);
  });

  test("a throwing sveltekit:shutdown listener is logged, cleanup and exit 0 still run", async () => {
    const { log, codes, shutdown } = setup();
    const listener = () => {
      throw new Error("listener broke");
    };
    events.on("sveltekit:shutdown", listener);

    try {
      await shutdown("SIGTERM");
    } finally {
      events.off("sveltekit:shutdown", listener);
    }

    expect(
      log.some(
        (entry) =>
          entry.startsWith("log:") &&
          entry.includes("sveltekit:shutdown listener failed: listener broke"),
      ),
    ).toBe(true);
    expect(log).toContain("cleanup");
    expect(codes).toEqual([0]);
  });

  test("a throwing cleanup is logged and exit 0 still runs", async () => {
    const { log, codes, shutdown } = setup({
      cleanup: async () => {
        throw new Error("disk full");
      },
    });

    await shutdown("SIGTERM");

    expect(
      log.some(
        (entry) => entry.startsWith("log:") && entry.includes("Shutdown cleanup failed: disk full"),
      ),
    ).toBe(true);
    expect(codes).toEqual([0]);
  });

  test("a server stop that does not drain in time is forced, then hooks run", async () => {
    const stopCalls: (boolean | undefined)[] = [];
    const { hooks, log, codes, shutdown } = setup({
      drainMs: 20,
      server: {
        stop: (force) => {
          stopCalls.push(force);
          if (force === true) return Promise.resolve();
          return new Promise<void>(() => {});
        },
      },
    });
    hooks.add("a", () => {
      log.push("ran:a");
    });

    await shutdown("SIGTERM");

    expect(stopCalls).toEqual([undefined, true]);
    expect(log).toContain("ran:a");
    expect(codes).toEqual([0]);
  });
});
