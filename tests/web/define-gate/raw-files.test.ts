import { describe, expect, test } from "bun:test";
import { formatChip, type Reference } from "@livespec/references";
import { rawFiles } from "../../../apps/web/src/lib/features/define-gate/domain/raw-files.ts";
import { capability, items, ops, requirement } from "./docs.ts";

const PATH = "specs/alpha/spec.md";

const chip = (id: string, version = 1, label = "Per-IP cap"): string => {
  const reference: Reference = { kind: "requirement", id, version };
  return formatChip(label, reference);
};

/** The raw files of a delta that rewrites the text of one requirement. */
function rewritten(before: string, after: string) {
  const living = [
    items.capability("a", capability("alpha")),
    items.requirement("r1", requirement("a", "Cap", 1, before)),
  ];
  return rawFiles(living, [ops.requirement("r1", "change", requirement("a", "Cap", 1, after))]);
}

/** The changed blocks of the only file, as `[kind, text, marked]`. */
const changes = (files: ReturnType<typeof rawFiles>) =>
  files.flatMap((file) =>
    file.blocks.flatMap(({ lines, referenceChanged }) =>
      lines.flatMap(({ kind, text }) =>
        kind === "same" ? [] : [[kind, text, referenceChanged] as const],
      ),
    ),
  );

const expectNoIds = (files: ReturnType<typeof rawFiles>): void => {
  const sent = JSON.stringify(files);
  for (const id of ["ref:", "@[", "item-old", "item-new"]) expect(sent).not.toContain(id);
};

const reading = "It SHALL follow Per-IP cap.";

describe("rawFiles", () => {
  test.each([
    ["target", chip("item-old"), chip("item-new")],
    ["version", chip("item-old", 1), chip("item-old", 2)],
  ])("a change of only the %s of a reference is listed and marked", (_, before, after) => {
    const files = rewritten(`It SHALL follow ${before}.`, `It SHALL follow ${after}.`);
    expect(files.map((file) => file.path)).toEqual([PATH]);
    expect(changes(files)).toEqual([
      ["removed", `${reading}\n`, false],
      ["added", reading, true],
    ]);
    expectNoIds(files);
  });

  test("a text change and a reference change in one line are a normal difference", () => {
    const files = rewritten(
      `It SHALL follow ${chip("item-old")}.`,
      `It SHALL obey ${chip("item-new")}.`,
    );
    expect(changes(files)).toEqual([
      ["removed", `${reading}\n`, false],
      ["added", "It SHALL obey Per-IP cap.\n", false],
    ]);
    expectNoIds(files);
  });

  test("marks each line of a file whose reference changed, and no other", () => {
    const files = rewritten(
      `One ${chip("item-old")}.\nTwo.\nKept.\nThree ${chip("item-old")}.`,
      `One ${chip("item-new")}.\nTwo more.\nKept.\nThree ${chip("item-old", 2)}.`,
    );
    expect(changes(files).filter(([kind]) => kind === "added")).toEqual([
      ["added", "One Per-IP cap.", true],
      ["added", "Two more.\n", false],
      ["added", "Three Per-IP cap.", true],
    ]);
    expectNoIds(files);
  });

  test("keeps the whole text of the file readable", () => {
    const [file] = rewritten(`It SHALL follow ${chip("item-old")}.`, `${chip("item-new")} holds.`);
    const shown = (file?.blocks ?? []).flatMap((block) => block.lines);
    expect(
      shown
        .filter((part) => part.kind !== "removed")
        .map((part) => part.text)
        .join(""),
    ).toContain("### Requirement: Cap\nPer-IP cap holds.\n");
  });

  test("a label over two lines is not cut into ids", () => {
    const label = "Per-IP\ncap";
    const files = rewritten(
      `It SHALL follow ${chip("item-old", 1, label)}.`,
      `It SHALL follow ${chip("item-new", 1, label)}.`,
    );
    expect(changes(files).map(([, , marked]) => marked)).toEqual([false, true]);
    expectNoIds(files);
  });

  test("a difference without a reference has no mark", () => {
    const files = rewritten("It SHALL cap.", "It SHALL cap harder.");
    expect(changes(files)).toEqual([
      ["removed", "It SHALL cap.\n", false],
      ["added", "It SHALL cap harder.\n", false],
    ]);
  });

  const block = (line: (n: number) => string): string =>
    Array.from({ length: 3000 }, (_, n) => line(n)).join("\n");

  test("a large rewritten block without a common line has no mark", () => {
    const files = rewritten(
      block((n) => `Old ${n} ${chip("item-old")}.`),
      block((n) => `New ${n} ${chip("item-new")}.`),
    );
    const added = changes(files).filter(([kind]) => kind === "added");
    expect(added.map(([, , marked]) => marked)).toEqual([false]);
    expect(added[0]?.[1].split("\n")).toHaveLength(3001);
    expectNoIds(files);
  });

  test("marks every line of a large block whose references all changed", () => {
    const files = rewritten(
      block((n) => `Line ${n} ${chip("item-old")}.`),
      block((n) => `Line ${n} ${chip("item-new")}.`),
    );
    const added = changes(files).filter(([kind]) => kind === "added");
    expect(added).toHaveLength(3000);
    expect(added.every(([, , marked]) => marked)).toBe(true);
    expectNoIds(files);
  });

  test("leaves a file whose text and references did not change out", () => {
    const text = `It SHALL follow ${chip("item-old")}.`;
    expect(rewritten(text, text)).toEqual([]);
  });
});
