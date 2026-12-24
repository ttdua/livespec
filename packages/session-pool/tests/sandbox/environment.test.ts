import { describe, expect, test } from "bun:test";
import { bunSandboxRunner } from "../../src/sandbox/check.ts";
import { withoutNonoSettings } from "../../src/sandbox/environment.ts";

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

  test("the check's runner passes on the given environment without them", async () => {
    const run = bunSandboxRunner({ NONO_ALLOW: "/u/x", PATH: "/bin", ONLY_HERE: "1" });
    const { stdout } = await run({ command: "/usr/bin/env", args: [], cwd: "/" });
    expect(stdout.split("\n").filter(Boolean).toSorted()).toEqual(["ONLY_HERE=1", "PATH=/bin"]);
  });
});
