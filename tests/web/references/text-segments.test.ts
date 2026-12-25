import { describe, expect, test } from "bun:test";
import { formatChip } from "@livespec/references";
import {
  plainText,
  textSegments,
} from "../../../apps/web/src/lib/features/references/domain/text-segments.ts";

const ref = { kind: "change", id: "c1", version: 3 } as const;

describe("textSegments", () => {
  test("Chip in a text", () => {
    const segments = textSegments("see @[cap](ref:change/c1@3) now");
    expect(segments).toEqual([
      { kind: "text", text: "see " },
      { kind: "chip", label: "cap", ref, forge: false },
      { kind: "text", text: " now" },
    ]);
    expect(segments.filter((s) => s.kind === "text").every((s) => !s.text.includes("ref:"))).toBe(
      true,
    );
  });
  test("Markup in text is not rendered", () => {
    const segments = textSegments("<b>x</b> @[cap](ref:change/c1@3)");
    expect(segments[0]).toEqual({ kind: "text", text: "<b>x</b> " });
    expect(segments[1]?.kind).toBe("chip");
  });
  test("a forge chip is marked", () => {
    const [chip] = textSegments("@[#12 Bug](ref:issue/12@1)");
    expect(chip).toMatchObject({ kind: "chip", forge: true });
  });
  test("a broken chip stays text", () => {
    expect(textSegments("@[x](ref:widget/w@1)")).toEqual([
      { kind: "text", text: "@[x](ref:widget/w@1)" },
    ]);
  });
  test("a label with ] and \\ round-trips", () => {
    const label = "a] b\\c";
    const [chip] = textSegments(formatChip(label, ref));
    expect(chip).toMatchObject({ kind: "chip", label });
  });
  test("plain text and empty text", () => {
    expect(textSegments("plain")).toEqual([{ kind: "text", text: "plain" }]);
    expect(textSegments("")).toEqual([]);
  });
});

describe("plainText", () => {
  test("a chip reads as its label, the text around it stays", () => {
    expect(plainText("Drop @[a\\] b](ref:change/c1@3) and @[#12](ref:issue/12@1)?")).toBe(
      "Drop a] b and #12?",
    );
  });
  test("text without chips is unchanged", () => {
    expect(plainText("<b>x</b> @[x](ref:widget/w@1)")).toBe("<b>x</b> @[x](ref:widget/w@1)");
  });
});
