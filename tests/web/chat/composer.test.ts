import { describe, expect, test } from "bun:test";
import { extractChips, formatChip } from "@livespec/references";
import {
  composerError,
  editedDraft,
  forgeChipOf,
  insertChip,
  isEmptyDraft,
  prefilledDraft,
  removeChipBefore,
} from "../../../apps/web/src/lib/features/chat/domain/composer.ts";

const ref = { kind: "requirement", id: "r1", version: 2 } as const;

describe("chips in the composer", () => {
  test("Chip replaces the trigger text at the cursor", () => {
    const edit = insertChip("see @Per and more", { start: 4, end: 8 }, "Per-IP cap", ref);
    const chip = formatChip("Per-IP cap", ref);
    expect(edit.text).toBe(`see ${chip} and more`);
    expect(edit.cursor).toBe(4 + chip.length + 1);
    expect(extractChips(edit.text)).toHaveLength(1);
  });

  test("Chip removed as a whole", () => {
    const chip = formatChip("Per-IP cap", ref);
    const text = `a ${chip}b`;
    const edit = removeChipBefore(text, 2 + chip.length);
    expect(edit).toEqual({ text: "a b", cursor: 2 });
    expect(removeChipBefore(text, 1)).toBeUndefined();
  });

  test("label escaping round-trips", () => {
    const label = "a]b\\c";
    const edit = insertChip("@", { start: 0, end: 1 }, label, {
      kind: "requirement",
      id: "r1",
      version: 2,
    });
    expect(edit.text).toContain(String.raw`@[a\]b\\c](ref:requirement/r1@2)`);
    const [chip] = extractChips(edit.text);
    expect(chip?.label).toBe(label);
    expect(chip?.reference).toEqual(ref);
  });

  test("broken chip stays text", () => {
    expect(extractChips("@[x](ref:widget/w@1)")).toEqual([]);
    expect(removeChipBefore("@[x](ref:widget/w@1)", 20)).toBeUndefined();
  });

  test("Forge item becomes a chip with its number as id", () => {
    expect(forgeChipOf({ number: 30, kind: "pull-request", title: "Add header" })).toEqual({
      label: "#30 Add header",
      ref: { kind: "pull-request", id: "30", version: 1 },
    });
  });
});

describe("limits", () => {
  test("length is counted in code points of the stored text", () => {
    expect(composerError("😀".repeat(20000))).toBeUndefined();
    expect(composerError("😀".repeat(20001))).toBe("too-long");
    expect(composerError("a".repeat(20001))).toBe("too-long");
  });

  test("blank text is empty", () => {
    expect(composerError("  \n ")).toBe("empty");
    expect(composerError("hi")).toBeUndefined();
  });

  test("chips count in the stored text", () => {
    const chip = formatChip("x", ref);
    expect(composerError(chip + "a".repeat(20000 - chip.length))).toBeUndefined();
    expect(composerError(chip + "a".repeat(20001 - chip.length))).toBe("too-long");
  });
});

describe("draft", () => {
  test("prefill counts as empty", () => {
    const draft = prefilledDraft("Per-IP cap", ref, "k1");
    expect(draft.text).toBe(`${formatChip("Per-IP cap", ref)} `);
    expect(isEmptyDraft(draft)).toBe(true);
    expect(isEmptyDraft({ ...draft, text: `${draft.text}more` })).toBe(false);
    expect(isEmptyDraft({ text: "", key: "k" })).toBe(true);
  });

  test("key kept across retries, renewed on edit", () => {
    const draft = { text: "hello", key: "k1" };
    expect(editedDraft(draft, "hello", "k2")).toBe(draft);
    expect(editedDraft(draft, "hello!", "k2")).toEqual({ text: "hello!", key: "k2" });
  });

  test("an edit drops the prefill mark", () => {
    const draft = prefilledDraft("x", ref, "k1");
    const edited = editedDraft(draft, `${draft.text}more`, "k2");
    expect(edited.prefill).toBeUndefined();
    expect(isEmptyDraft(edited)).toBe(false);
  });
});
