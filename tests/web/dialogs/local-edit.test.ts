import { describe, expect, test } from "bun:test";
import { editAfterSave } from "../../../apps/web/src/lib/features/dialogs/domain.ts";

describe("editAfterSave", () => {
  const saved = { key: "fixture:a", value: { notes: "first" } };

  test("the saved edit is dropped, so the stored draft is shown", () => {
    expect(editAfterSave(saved, saved)).toBeUndefined();
  });

  test("an edit made while the save ran is kept, even with the same content", () => {
    const newer = { key: saved.key, value: { ...saved.value } };
    expect(editAfterSave(newer, saved)).toBe(newer);
  });

  test("without an edit nothing appears", () => {
    expect(editAfterSave(undefined, saved)).toBeUndefined();
  });
});
