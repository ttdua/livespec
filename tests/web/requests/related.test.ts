import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { RequestView } from "@livespec/requests";
import {
  requestDialogView,
  type RequestGroupItem,
} from "../../../apps/web/src/lib/features/requests/domain.ts";
import { content, ref, requestView, round } from "./support.ts";

const groupsOf = (over: Partial<RequestView> = {}) =>
  requestDialogView(requestView(over), (s) => s).groups;

const itemsOf = (over: Partial<RequestView>, id: string) =>
  groupsOf(over).find((g) => g.id === id)?.items;

const cited = (
  kind: Parameters<typeof ref>[0],
  id: string,
  trackVersion = true,
): RequestGroupItem => ({
  kind: "reference",
  reference: ref(kind, id),
  label: kind.replaceAll("-", " "),
  trackVersion,
});

describe("related groups", () => {
  test("Groups of a question", () => {
    const evidence = [ref("requirement", "req-limit"), ref("issue", "12")];

    expect(groupsOf({ content: content({ evidence }) })).toEqual([
      { id: "spec", label: "Spec", items: [cited("requirement", "req-limit")] },
      { id: "work", label: "Work", items: [cited("change", "per-ip-cap", false)] },
      { id: "code", label: "Code", items: [] },
      { id: "review", label: "Review", items: [] },
      { id: "origin", label: "Origin", items: [cited("issue", "12")] },
      { id: "history", label: "History", items: [] },
    ]);
  });

  test("each kind lands in its group", () => {
    const evidence = [
      ref("requirement", "a"),
      ref("capability", "b"),
      ref("scenario", "c"),
      ref("document", "d"),
      ref("unit", "e"),
      ref("session", "f"),
      ref("pull-request", "7"),
      ref("finding", "g"),
      ref("shaping", "h"),
      ref("request", "rq-2"),
    ];
    const kinds = groupsOf({ content: content({ evidence }) }).map((g) =>
      g.items.map((i) => (i.kind === "reference" ? i.reference.kind : i.kind)),
    );

    expect(kinds).toEqual([
      ["requirement", "capability", "scenario", "document"],
      ["change", "unit", "session"],
      ["pull-request"],
      ["finding"],
      ["shaping"],
      ["request"],
    ]);
  });

  test("Item cited twice", () => {
    const twice = [ref("requirement", "req-limit", 2)];
    const items = itemsOf(
      {
        content: content({ evidence: twice }),
        claims: [{ text: "c", evidence: twice, support: "supported" }],
      },
      "spec",
    );

    expect(items).toHaveLength(1);
  });

  test("the subject and the origin's unit and session are included", () => {
    const over = {
      subject: { kind: "shaping", shapingId: idOf("shaping", "sh-1") },
      origin: { unitId: idOf("unit", "u-77"), sessionId: idOf("session", "s-99") },
      content: content({ evidence: [] }),
    } as const;

    expect(itemsOf(over, "origin")).toEqual([cited("shaping", "sh-1", false)]);
    expect(itemsOf(over, "work")).toEqual([
      cited("unit", "u-77", false),
      { kind: "session", id: "s-99" },
    ]);
  });

  test("a gate's findings are listed with their titles, but not a review still running", () => {
    const findings = [
      { id: "f-1", title: "No timeout case", severity: "major", open: true },
      { id: "round:r-2", title: "Review in progress", severity: "major", open: true },
    ];

    expect(itemsOf({ kind: "define-gate", findings }, "review")).toEqual([
      {
        kind: "reference",
        reference: ref("finding", "f-1"),
        label: "No timeout case",
        trackVersion: false,
      },
    ]);
  });

  test("earlier rounds are rows of History and the request itself is not listed", () => {
    const over = {
      round: 2,
      rounds: [round(1), round(2, { outcome: "open" })],
      content: content({ evidence: [ref("request", "rq-1")] }),
    } as const;

    expect(itemsOf(over, "history")).toEqual([
      { kind: "round", round: 1, outcome: "changes requested" },
    ]);
  });
});

describe("related item named and cited", () => {
  test("keeps the cited version so its chip can say changed", () => {
    const over = {
      origin: { unitId: idOf("unit", "u-77") },
      content: content({ evidence: [ref("unit", "u-77", 3)] }),
    } as const;

    expect(itemsOf(over, "work")?.[1]).toEqual({
      kind: "reference",
      reference: ref("unit", "u-77", 3),
      label: "unit",
      trackVersion: true,
    });
  });
});
