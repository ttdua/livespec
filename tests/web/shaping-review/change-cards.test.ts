import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { changeCards } from "../../../apps/web/src/lib/features/shaping-review/domain/change-cards.ts";
import { brief, LOGIN, own, proposed } from "./briefs.ts";

const open = {
  brief,
  edits: own,
  names: ["rate-limit-2", "per-ip-cap"],
  closed: false,
  changeNames: { [LOGIN]: "add-login" },
};

describe("change cards", () => {
  test("Taken name shows its suffix", () => {
    const [first, second] = changeCards(open);
    expect([first?.title, first?.taken]).toEqual([
      "rate-limit-2",
      "Will be named rate-limit-2, because rate-limit is taken.",
    ]);
    expect([second?.title, second?.taken]).toEqual(["per-ip-cap", undefined]);
  });

  test("a comment keeps the base name of the submitted brief after a rename", () => {
    const edits = [{ ...own[0]!, base: "request-limit" }, own[1]!];
    const [first] = changeCards({ ...open, edits, names: undefined });
    expect([first?.title, first?.target, first?.label]).toEqual([
      "request-limit",
      "proposed/rate-limit",
      "rate-limit",
    ]);
  });

  test("the dependencies offered are the other changes and the existing ones named", () => {
    const [, second] = changeCards(open);
    expect(second?.options.map(({ label, checked }) => [label, checked])).toEqual([
      ["rate-limit-2", true],
      ["add-login", false],
    ]);
    expect(second?.dependsOn).toEqual(["rate-limit-2"]);
  });

  test("an unknown existing change reads `a change`", () => {
    const depending = proposed("a", {
      dependsOn: [{ change: idOf("change", "change_gone") }],
    });
    const [card] = changeCards({
      ...open,
      brief: { ...brief, changes: [depending], amendments: [] },
      edits: [{ base: "a", priority: "normal", dependsOn: depending.dependsOn }],
    });
    expect(card?.dependsOn).toEqual(["a change"]);
  });

  test("a closed review names the created changes and notes no suffix", () => {
    const cards = changeCards({ ...open, closed: true, names: ["rate-limit-2", "per-ip-cap"] });
    expect(cards.map(({ title, taken }) => [title, taken])).toEqual([
      ["rate-limit-2", undefined],
      ["per-ip-cap", undefined],
    ]);
    expect(cards[1]?.dependsOn).toEqual(["rate-limit-2"]);
  });
});

describe("change card contents", () => {
  test("an emptied name leaves the submitted one in every label", () => {
    const edits = [{ ...own[0]!, base: "" }, own[1]!];
    const [first, second] = changeCards({ ...open, edits, names: undefined });
    expect(first?.title).toBe("rate-limit");
    expect(second?.options[0]?.label).toBe("rate-limit");
  });

  test("Brief is shown in full: a card has a section for each written field", () => {
    const full = proposed("a", {
      constraints: ["one"],
      openQuestions: ["two?"],
      affected: ["api"],
      covers: [12],
    });
    const cards = changeCards({
      ...open,
      brief: { ...brief, changes: [full, proposed("b")] },
      edits: [
        { base: "a", priority: "normal", dependsOn: [] },
        { base: "b", priority: "normal", dependsOn: [] },
      ],
    });
    expect(cards[0]?.sections.map(({ heading, lines }) => [heading, lines])).toEqual([
      ["Intent", ["Intent of a"]],
      ["Scope", ["api"]],
      ["Out of scope", ["ui"]],
      ["Constraints", ["one"]],
      ["Open questions", ["two?"]],
      ["Affects", ["api"]],
      ["Covers", ["#12"]],
    ]);
    expect(cards[1]?.sections.map(({ heading }) => heading)).toEqual([
      "Intent",
      "Scope",
      "Out of scope",
    ]);
  });
});
