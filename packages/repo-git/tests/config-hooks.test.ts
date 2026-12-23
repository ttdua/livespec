import { describe, expect, test } from "bun:test";
import { configHooksSkipReason } from "./support/config-hooks.ts";

describe("skip reason of the configured hook tests", () => {
  test.each(["git version 2.39.5 (Apple Git-154)", "git version 2.53.0", "git version 1.9.1"])(
    "%s does not read [hook] sections",
    (version) => {
      expect(configHooksSkipReason(version)).toBe("this git does not read [hook] sections");
    },
  );

  test.each(["git version 2.56.1", "git version 3.0.0"])("%s runs the tests", (version) => {
    expect(configHooksSkipReason(version)).toBeNull();
  });
});
