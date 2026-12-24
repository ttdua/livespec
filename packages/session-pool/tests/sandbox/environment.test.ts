import { afterEach, describe, expect, test } from "bun:test";
import { bunSandboxRunner } from "../../src/sandbox/check.ts";
import { withoutNonoSettings } from "../../src/sandbox/environment.ts";

afterEach(() => {
  delete process.env.NONO_ALLOW;
});

describe("the environment of a nono run", () => {
  test("loses nono's own settings and nothing else", () => {
    const env = {
      NONO_ALLOW: "/u/x",
      NONO_PROFILE: "open",
      PATH: "/bin",
      HOME: "/u/x",
      MY_NONO_NOTE: "kept",
      EMPTY: "",
      UNSET: undefined,
    };
    expect(withoutNonoSettings(env)).toEqual({
      PATH: "/bin",
      HOME: "/u/x",
      MY_NONO_NOTE: "kept",
      EMPTY: "",
    });
  });

  test("the check's runner passes none of them on", async () => {
    process.env.NONO_ALLOW = "/u/x";
    const { stdout } = await bunSandboxRunner({ command: "/usr/bin/env", args: [], cwd: "/" });
    expect(stdout).not.toContain("NONO_");
    expect(stdout).toContain("PATH=");
  });
});
