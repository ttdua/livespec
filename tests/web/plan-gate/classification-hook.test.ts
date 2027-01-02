import { describe, expect, test } from "bun:test";
import { useClassificationEdits } from "../../../apps/web/src/lib/features/plan-gate/hooks/use-classification-edits.svelte.ts";
import { shownUnit } from "./plans.ts";

const form = shownUnit("form", { tags: ["frontend"], inferred: ["frontend"] });

function hook(locked = false) {
  let edits: unknown;
  const classification = useClassificationEdits({
    units: () => [form],
    draft: () => ({
      value: { edits },
      setEdits: (next: unknown) => {
        edits = next;
      },
    }),
    locked: () => locked,
  });
  return { classification, edits: () => edits };
}

describe("classification edits hook", () => {
  test("Edit and approve: the raw values of the controls are kept", () => {
    const h = hook();

    h.classification.setDifficulty(form, "high");
    h.classification.setBuildMode(form, "inline");
    h.classification.setTag(form, "data", true);

    expect(h.edits()).toEqual([
      { unit: form.id, difficulty: "high", added: ["data"], buildMode: "inline" },
    ]);
    h.classification.setTag(form, "data", false);
    expect(h.classification.of(form).tags).toEqual(["frontend"]);
  });

  test("an unknown raw value changes nothing", () => {
    const h = hook();

    h.classification.setDifficulty(form, "huge");
    h.classification.setBuildMode(form, "both");
    h.classification.setTag(form, "nonsense", true);

    expect(h.edits()).toBeUndefined();
  });

  test("Edit and approve: nothing changes while an answer is on its way", () => {
    const h = hook(true);

    h.classification.setDifficulty(form, "high");

    expect(h.edits()).toBeUndefined();
  });
});
