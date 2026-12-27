import { describe, expect, test } from "bun:test";
import { sessionDialog } from "../../../apps/web/src/lib/features/requests/domain.ts";

describe("sessionDialog", () => {
  test("the Session button opens the dialog of its session", () => {
    expect(sessionDialog("s-99")).toEqual({ kind: "session", id: "s-99" });
  });
});
