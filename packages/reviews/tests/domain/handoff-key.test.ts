import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { findingOfHandoffKey, handoffKey } from "../../src/domain/handoff-key.ts";

describe("handoff key", () => {
  test("a built key parses back to its finding", () => {
    const id = idOf("finding", "f-1");
    expect(handoffKey(id)).toBe("finding:f-1:handoff");
    expect(findingOfHandoffKey(handoffKey(id))).toBe(id);
  });

  test("another key names no finding", () => {
    for (const key of ["finding:f-1", "change:c:context", "x:finding:f-1:handoff"]) {
      expect(findingOfHandoffKey(key)).toBeUndefined();
    }
  });
});
