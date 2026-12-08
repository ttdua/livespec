import { describe, expect, test } from "bun:test";
import {
  formatDialogRef,
  parseDialogRef,
} from "../../../apps/web/src/lib/features/dialogs/domain.ts";

describe("dialog ref", () => {
  test("parses kind and id", () => {
    expect(parseDialogRef("fixture:a")).toEqual({ kind: "fixture", id: "a" });
  });

  test("splits at the first colon", () => {
    expect(parseDialogRef("file:src/a.ts:12")).toEqual({ kind: "file", id: "src/a.ts:12" });
  });

  test.each(["bad", "Fixture:a", "fixture:", ":a"])("rejects %p", (raw) => {
    expect(parseDialogRef(raw)).toBeNull();
  });

  test("format inverts parse", () => {
    expect(formatDialogRef({ kind: "file", id: "src/a.ts:12" })).toBe("file:src/a.ts:12");
  });
});
