import { describe, expect, test } from "bun:test";
import { SCOUT_EVIDENCE_CAPS } from "@livespec/mcp";
import { MAX_PATH_TEXT, MAX_TEXT } from "@livespec/scouts";

describe("Scout evidence caps parity", () => {
  test("the scout tool caps equal the scouts domain caps", () => {
    expect(SCOUT_EVIDENCE_CAPS).toEqual({
      path: MAX_PATH_TEXT,
      command: MAX_TEXT,
      output: MAX_TEXT,
      url: MAX_PATH_TEXT,
    });
  });
});
