import { describe, expect, test } from "bun:test";
import {
  liveItem,
  outcomeLabel,
  refusalTarget,
  relatedRows,
} from "../../../apps/web/src/lib/features/requests/domain.ts";

describe("outcomeLabel", () => {
  test("reads a round outcome as words", () => {
    expect(outcomeLabel("changes-requested")).toBe("changes requested");
    expect(outcomeLabel("answered")).toBe("answered");
  });
});

describe("liveItem", () => {
  test("leaves the panel part out of both versions, read when asked", () => {
    let latest: string | undefined = "b#2";
    const live = liveItem(
      () => "a#1",
      () => latest,
    );
    expect([live.version(), live.latest()]).toEqual(["a", "b"]);
    latest = undefined;
    expect(live.latest()).toBeUndefined();
  });
});

describe("relatedRows", () => {
  test("turns chips, sessions and earlier rounds into keyed rows", () => {
    const reference = { kind: "change", id: "c1", version: 1 } as const;
    const chip = { kind: "reference", reference, label: "change", trackVersion: false } as const;
    const rows = relatedRows([
      chip,
      { kind: "session", id: "s1" },
      { kind: "round", round: 1, outcome: "changes requested" },
    ]);
    expect(rows).toEqual([
      {
        key: "ref:change/c1@1",
        item: chip,
      },
      { key: "session:s1", item: { sessionId: "s1" } },
      { key: "round:1", text: "Round 1 · changes requested" },
    ]);
  });
});

describe("refusalTarget", () => {
  const none = { choice: [], ownAnswer: [], notes: [], contentVersion: [], error: undefined };

  test("is the first refused field, in the order of the form", () => {
    expect(refusalTarget({ ...none, choice: ["x"], notes: ["y"] })).toBe("choice");
    expect(refusalTarget({ ...none, ownAnswer: ["x"], notes: ["y"] })).toBe("ownAnswer");
    expect(refusalTarget({ ...none, notes: ["y"], contentVersion: ["z"] })).toBe("notes");
  });

  test("is the message for a refusal without a field", () => {
    expect(refusalTarget({ ...none, contentVersion: ["stale"] })).toBe("message");
    expect(refusalTarget({ ...none, error: "not sent" })).toBe("message");
  });

  test("is nothing without a refusal", () => {
    expect(refusalTarget(none)).toBeUndefined();
  });
});
