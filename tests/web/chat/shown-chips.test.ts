import { describe, expect, test } from "bun:test";
import { shownChips } from "../../../apps/web/src/lib/features/chat/domain/shown-chips.ts";
import type { ChatEntryView } from "../../../apps/web/src/lib/features/chat/domain/views.ts";

const entry = (
  message: Partial<ChatEntryView["message"]>,
  routing?: ChatEntryView["routing"],
): ChatEntryView => ({
  message: {
    id: "m1",
    author: "orchestrator",
    text: "",
    at: "2026-01-01T00:00:00.000Z",
    widgets: [],
    ...message,
  },
  ...(routing === undefined ? {} : { routing }),
});

const noCard: (changeId: string) => boolean = () => false;

const refsOf = (entries: readonly ChatEntryView[], hasCard = noCard) =>
  [...shownChips(entries, hasCard).values()].flatMap((chip) => ("ref" in chip ? [chip.ref] : []));

const forgeOf = (entries: readonly ChatEntryView[]) =>
  [...shownChips(entries, noCard).values()].flatMap((chip) => ("item" in chip ? [chip.item] : []));

describe("shownChips", () => {
  test("holds every version of a chip, each once", () => {
    const text = "@[a](ref:change/c1@1) @[a](ref:change/c1@2) @[a](ref:change/c1@2)";

    expect(refsOf([entry({ text })])).toEqual(["ref:change/c1@1", "ref:change/c1@2"]);
  });

  test("holds the forge items of chips and widgets, each once", () => {
    const entries = [entry({ text: "@[#1](ref:issue/1@1)", widgets: ["ref:issue/1@1"] })];

    expect(forgeOf(entries)).toEqual([{ kind: "issue", number: 1 }]);
    expect(refsOf(entries)).toEqual([]);
  });

  test("holds the change of a thread and of the routing of a user message", () => {
    const entries = [
      entry({ thread: { kind: "change", id: "c1" } }),
      entry(
        { author: "user" },
        { current: { decision: "attach", changeId: "c2", at: "" }, history: [] },
      ),
    ];

    expect(refsOf(entries)).toEqual(["ref:change/c1@1", "ref:change/c2@1"]);
  });

  test("holds the chip the related panel shows for a change card", () => {
    const entries = [entry({ widgets: ["ref:change/c1@2"] })];

    expect(refsOf(entries, () => true)).toEqual(["ref:change/c1@2"]);
  });

  test("leaves out a change card that no chip stands beside", () => {
    const entries = [entry({ text: "@[a](ref:change/c1@1)", widgets: ["ref:change/c1@2"] })];

    expect(refsOf(entries, () => true)).toEqual(["ref:change/c1@1"]);
  });
});
