import { describe, expect, test } from "bun:test";

describe("@livespec/session-pool entries", () => {
  for (const entry of ["", "/server", "/acp", "/fakes", "/testing"]) {
    test(`entry ${entry || "root"} is importable`, async () => {
      expect(await import(`@livespec/session-pool${entry}`)).toBeDefined();
    });
  }
});
