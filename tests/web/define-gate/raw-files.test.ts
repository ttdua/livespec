import { describe, expect, test } from "bun:test";
import type { DeltaOp } from "@livespec/durable-docs";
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

/** The added lines that say their reference changed. */
const marked = (files: ReturnType<typeof rawFiles>): readonly string[] =>
  changes(files).flatMap(([, text, isMarked]) => (isMarked ? [text] : []));

const added = (files: ReturnType<typeof rawFiles>): string =>
  changes(files)
    .flatMap(([kind, text]) => (kind === "added" ? [text] : []))
    .join("");

/** The raw files of a delta that renames a capability and rewrites its only requirement. */
function renamed(before: string, after: string) {
  const living = [
    items.capability("a", capability("alpha")),
    items.requirement("r1", requirement("a", "Cap", 1, before)),
  ];
  return rawFiles(living, [
    ops.capability("a", "change", capability("beta")),
    ops.requirement("r1", "change", requirement("a", "Cap", 1, after)),
  ]);
}

const x = (id: string, version = 1): string => `It SHALL follow ${chip(id, version)}.`;

describe("rawFiles over moved lines", () => {
  test("Moved line with another reference", () => {
    const moved = (id: string): string => `Moved ${chip(id, 1, "Burst cap")}.`;
    const stays = `Only moved ${chip("item-old", 1, "Idle cap")}.`;
    const renamedLine = (id: string): string => `Renamed ${chip(id, 1, "Body cap")}.`;
    const living = [
      items.capability("a", capability("alpha")),
      items.requirement(
        "r1",
        requirement(
          "a",
          "Cap",
          1,
          [moved("item-old"), "Kept one.", "Kept two.", stays, "Kept three.", "Kept four."].join(
            "\n",
          ),
        ),
      ),
      items.capability("g", capability("gamma")),
      items.requirement("r2", requirement("g", "Body", 1, renamedLine("item-old"))),
    ];

    const files = rawFiles(living, [
      ops.requirement(
        "r1",
        "change",
        requirement(
          "a",
          "Cap",
          1,
          ["Kept one.", "Kept two.", moved("item-new"), "Kept three.", "Kept four.", stays].join(
            "\n",
          ),
        ),
      ),
      ops.capability("g", "change", capability("delta")),
      ops.requirement("r2", "change", requirement("g", "Body", 1, renamedLine("item-new"))),
    ]);

    expect(marked(files)).toEqual(["Moved Burst cap.", "Renamed Body cap."]);
    expect(added(files)).toContain("Only moved Idle cap.");
    expectNoIds(files);
  });

  test("a line moved past another and retargeted is marked", () => {
    const files = rewritten(`${x("item-old")}\nKept.`, `Kept.\n${x("item-new")}`);
    expect(marked(files)).toEqual([reading]);
    expectNoIds(files);
  });

  test("of two lines that read alike only the new reference is marked", () => {
    const files = rewritten(
      `${x("item-old", 1)}\n${x("item-old", 2)}`,
      `${x("item-old", 2)}\n${x("item-new")}`,
    );
    expect(marked(files)).toEqual([reading]);
    expect(changes(files).map(([kind]) => kind)).toEqual(["removed", "added"]);
  });

  test("a line that only moved never takes the partner of a changed one", () => {
    const files = rewritten(
      `${x("item-old", 1)}\n${x("item-old", 2)}\nKept.\nKept too.`,
      `${x("item-new")}\nKept.\nKept too.\n${x("item-old", 1)}`,
    );
    expect(changes(files).flatMap(([kind, , m]) => (kind === "added" ? [m] : []))).toEqual([
      true,
      false,
    ]);
    expectNoIds(files);
  });

  test("a line that only moved has no mark", () => {
    const files = rewritten(
      `${x("item-old")}\nKept.\nKept too.`,
      `Kept.\nKept too.\n${x("item-old")}`,
    );
    expect(added(files)).toBe(`${reading}\n`);
    expect(marked(files)).toEqual([]);
  });

  test("a renamed capability marks the retargeted line and not the unchanged one", () => {
    const kept = `Keeps ${chip("item-old", 1, "Idle cap")}.`;
    const files = renamed(`${x("item-old")}\n${kept}`, `${x("item-new")}\n${kept}`);
    expect(files.map((file) => file.path)).toEqual([PATH, "specs/beta/spec.md"]);
    expect(marked(files)).toEqual([reading]);
    expect(added(files)).toContain("Keeps Idle cap.");
    expectNoIds(files);
  });

  test("marks every one of many lines that read alike with other references", () => {
    const lines = (id: string): string =>
      Array.from({ length: 3000 }, (_, n) => x(id, n + 1)).join("\n");
    const files = rewritten(lines("item-old"), lines("item-new"));
    expect(marked(files)).toHaveLength(3000);
    expectNoIds(files);
  });
});

/** How many lines of each file say their reference changed. */
const markedByFile = (files: ReturnType<typeof rawFiles>) =>
  Object.fromEntries(files.map((file) => [file.path, marked([file]).length]));

const burst = (id: string): string => `It SHALL follow ${chip(id, 1, "Burst")}.`;
const plainBurst = "It SHALL follow Burst.";

/**
 * The raw files of a delta over `alpha` and `gamma`: the requirement of `gamma` changes its line in
 * place from item A to item B, and `alpha`, sorted first, changes as given.
 */
function besideChangedLine(alphaText: string, alphaOps: readonly DeltaOp[]) {
  const living = [
    items.capability("a", capability("alpha")),
    items.requirement("r1", requirement("a", "Cap", 1, alphaText)),
    items.capability("g", capability("gamma")),
    items.requirement("r2", requirement("g", "Body", 1, burst("item-a"))),
  ];
  return rawFiles(living, [
    ...alphaOps,
    ops.requirement("r2", "change", requirement("g", "Body", 1, burst("item-b"))),
  ]);
}

describe("rawFiles pairs by closeness", () => {
  test.each([
    ["dropped", burst("item-a"), plainBurst],
    ["gained", plainBurst, burst("item-a")],
  ])("a %s reference is marked", (_, before, after) => {
    const files = rewritten(before, after);
    expect(marked(files)).toEqual([plainBurst]);
    expectNoIds(files);
  });

  test("a new line of an earlier file does not take the partner of a changed line", () => {
    const files = besideChangedLine("Kept.", [
      ops.requirement("r3", "add", requirement("a", "New", 2, burst("item-c"))),
    ]);
    expect(markedByFile(files)).toEqual({ [PATH]: 0, "specs/gamma/spec.md": 1 });
  });

  test("a new line above does not take the partner of a changed line", () => {
    const living = [
      items.capability("a", capability("alpha")),
      items.requirement("r1", requirement("a", "Cap", 2, burst("item-a"))),
    ];
    const files = rawFiles(living, [
      ops.requirement("r3", "add", requirement("a", "New", 1, burst("item-c"))),
      ops.requirement("r1", "change", requirement("a", "Cap", 2, burst("item-b"))),
    ]);
    const shown = files.flatMap((file) => file.blocks);
    const at = shown.findIndex((block) => block.referenceChanged);
    const textBefore = shown
      .slice(0, at)
      .flatMap((block) => block.lines.map((part) => part.text))
      .join("");
    expect(marked(files)).toEqual([plainBurst]);
    expect(textBefore).toContain("### Requirement: Cap\n");
  });

  test("a line deleted elsewhere does not take the place of a line changed in place", () => {
    const files = besideChangedLine(`Kept.\n${burst("item-b")}`, [
      ops.requirement("r1", "change", requirement("a", "Cap", 1, "Kept.")),
    ]);
    expect(markedByFile(files)).toEqual({ [PATH]: 0, "specs/gamma/spec.md": 1 });
  });
});

describe("rawFiles over all files pass by pass", () => {
  test.each([
    ["later", "alpha", "gamma"],
    ["earlier", "gamma", "alpha"],
  ])("a line moved to a %s file leaves the replaced hunk the other partner", (_, from, to) => {
    const living = [
      items.capability("f", capability(from)),
      items.requirement(
        "r1",
        requirement("f", "Cap", 1, `${x("item-old", 1)}\n${x("item-old", 2)}`),
      ),
      items.capability("t", capability(to)),
      items.requirement("r2", requirement("t", "Body", 1, "Kept.")),
    ];

    const files = rawFiles(living, [
      ops.requirement("r1", "change", requirement("f", "Cap", 1, x("item-new"))),
      ops.requirement("r2", "change", requirement("t", "Body", 1, `Kept.\n${x("item-old", 1)}`)),
    ]);

    expect(markedByFile(files)).toEqual({
      [`specs/${from}/spec.md`]: 1,
      [`specs/${to}/spec.md`]: 0,
    });
    expectNoIds(files);
  });
});
