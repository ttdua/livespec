import { describe, expect, test } from "bun:test";
import { credentialEnv, redact } from "../../src/git-cli/credentials.ts";

const auth = { username: "u", token: "t0k" };

describe("credentialEnv", () => {
  test("installs a one-shot helper that reads the environment", () => {
    expect(credentialEnv(auth)).toEqual({
      GIT_CONFIG_COUNT: "4",
      GIT_CONFIG_KEY_0: "credential.helper",
      GIT_CONFIG_VALUE_0: "",
      GIT_CONFIG_KEY_1: "credential.helper",
      GIT_CONFIG_VALUE_1:
        '!f() { echo "username=$LIVESPEC_GIT_USERNAME"; echo "password=$LIVESPEC_GIT_TOKEN"; }; f',
      GIT_CONFIG_KEY_2: "core.hooksPath",
      GIT_CONFIG_VALUE_2: "/dev/null",
      GIT_CONFIG_KEY_3: "core.fsmonitor",
      GIT_CONFIG_VALUE_3: "",
      LIVESPEC_GIT_USERNAME: "u",
      LIVESPEC_GIT_TOKEN: "t0k",
    });
  });
});

describe("redact", () => {
  test("replaces every occurrence of the token", () => {
    expect(redact("x t0k y t0k", auth)).toBe("x *** y ***");
  });

  test("leaves text alone without credentials", () => {
    expect(redact("x t0k y", undefined)).toBe("x t0k y");
  });

  test("ignores an empty token", () => {
    expect(redact("x", { username: "u", token: "" })).toBe("x");
  });
});
