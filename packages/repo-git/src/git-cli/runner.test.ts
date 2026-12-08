import { describe, expect, test } from "bun:test";
import { bunCommandRunner } from "./runner.ts";

describe("bunCommandRunner", () => {
  test("runs git and captures output", async () => {
    const result = await bunCommandRunner(["--version"], { env: {}, timeoutMs: 5000 });
    expect(result.code).toBe(0);
    expect(result.stdout.startsWith("git version")).toBe(true);
    expect(result.timedOut).toBe(false);
  });

  test("passes the given environment to git", async () => {
    const result = await bunCommandRunner(["var", "GIT_AUTHOR_IDENT"], {
      env: { GIT_AUTHOR_NAME: "Zed", GIT_AUTHOR_EMAIL: "z@example.com" },
      timeoutMs: 5000,
    });
    expect(result.stdout).toContain("Zed <z@example.com>");
  });

  test("children see an allow-listed environment only", async () => {
    process.env.LIVESPEC_SENTINEL = "leak";
    try {
      const result = await bunCommandRunner(["-c", "alias.e=!env", "e"], {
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
    const result = await bunCommandRunner(["-c", "alias.slow=!sleep 5", "slow"], {
      env: {},
      timeoutMs: 100,
    });
    expect(result.timedOut).toBe(true);
  });

  test("returns promptly although a child keeps the pipes open", async () => {
    const started = performance.now();
    const result = await bunCommandRunner(["-c", "alias.slow=!sleep 5", "slow"], {
      env: {},
      timeoutMs: 100,
    });
    expect(result.timedOut).toBe(true);
    expect(performance.now() - started).toBeLessThan(4000);
  });
});
