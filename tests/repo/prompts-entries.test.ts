import { describe, expect, test } from "bun:test";
import { PROMPT_SET_VERSION } from "@livespec/prompts";

describe("@livespec/prompts entries", () => {
  test("root entry exports PROMPT_SET_VERSION as a number", () => {
    expect(typeof PROMPT_SET_VERSION).toBe("number");
  });
});
