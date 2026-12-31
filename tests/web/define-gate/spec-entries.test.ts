import { describe, expect, test } from "bun:test";
import { specChanges } from "../../../apps/web/src/lib/features/define-gate/domain/spec-entries.ts";
import type { SpecEntry } from "../../../apps/web/src/lib/features/define-gate/domain/types.ts";
import { capability, docId, items, ops, requirement } from "./docs.ts";

const text = (diff: SpecEntry["title"]) => diff.map((part) => part.text).join("");
const summary = (entry: SpecEntry) => [entry.mark, text(entry.title)];
const fields = (entry: SpecEntry | undefined) =>
  entry?.fields.map((field) => [field.label, text(field.diff)]);

describe("spec entries", () => {
  test("requirements are marked and grouped by capability name, then position", () => {
    const living = [
      items.capability("z", capability("zeta")),
      items.capability("a", capability("alpha")),
      items.requirement("r1", requirement("a", "Second", 2)),
      items.requirement("r2", requirement("a", "Third", 3)),
    ];
    const changes = specChanges(living, [
      ops.requirement("r3", "add", requirement("z", "Last", 1)),
      ops.requirement("r2", "remove", null),
      ops.requirement("r4", "add", requirement("a", "First", 1)),
      ops.requirement("r1", "change", requirement("a", "Second", 2, "Changed.")),
    ]);
    expect(
      changes.capabilities.map((group) => [group.name, group.requirements.map(summary)]),
    ).toEqual([
      [
        "alpha",
        [
          ["new", "First"],
          ["changed", "Second"],
          ["removed", "Third"],
        ],
      ],
      ["zeta", [["new", "Last"]]],
    ]);
    expect(changes.capabilities.map((group) => group.entry)).toEqual([undefined, undefined]);
    expect(changes.others).toEqual([]);
  });

  test("Removed capability lists its requirements", () => {
    const living = [
      items.capability("a", capability("alpha", "Caps requests.", ["src/**"])),
      items.requirement("r1", requirement("a", "One", 1)),
      items.requirement("r2", requirement("a", "Two", 2)),
    ];
    const [group] = specChanges(living, [ops.capability("a", "remove", null)]).capabilities;
    expect(group?.entry && summary(group.entry)).toEqual(["removed", "alpha"]);
    expect(fields(group?.entry)).toEqual([
      ["Purpose", "Caps requests."],
      ["Owned paths", "src/**"],
    ]);
    expect(group?.requirements.map(summary)).toEqual([
      ["removed", "One"],
      ["removed", "Two"],
    ]);
    expect(group?.requirements.map(fields)).toEqual([
      [["Text", "One SHALL hold."]],
      [["Text", "Two SHALL hold."]],
    ]);
    expect(group?.requirements[0]?.fields[0]?.diff).toEqual([
      { kind: "same", text: "One SHALL hold." },
    ]);
  });

  test("Every kind of item has an entry", () => {
    const decision = { number: 1, title: "Use files", body: "Files.", supersededBy: null };
    const living = [
      items.capability("a", capability("alpha", "Caps.")),
      items.decision("d", { ...decision, status: "accepted" }),
      items.product("p", { text: "A product." }),
      items.constraints("c", { text: "Bun only." }),
    ];
    const changes = specChanges(living, [
      ops.constraints("c", "change", { text: "Bun 2 only." }),
      ops.product("p", "change", { text: "A better product." }),
      ops.decision("d", "change", { ...decision, body: "Rows.", status: "accepted" }),
      ops.capability("a", "change", capability("alpha", "Caps harder.")),
      ops.term("t", "add", { term: "Cap", definition: "A limit." }),
    ]);
    const [group] = changes.capabilities;
    expect(group?.entry && summary(group.entry)).toEqual(["changed", "alpha"]);
    expect(group?.entry?.fields[0]?.diff).toEqual([
      { kind: "same", text: "Caps" },
      { kind: "added", text: " harder" },
      { kind: "same", text: "." },
    ]);
    expect(changes.others.map((entry) => [entry.kind, ...summary(entry)])).toEqual([
      ["glossary-term", "new", "Cap"],
      ["decision", "changed", "Use files"],
      ["product", "changed", "Product"],
      ["constraints", "changed", "Constraints"],
    ]);
    expect(changes.others.slice(1).map((entry) => entry.fields[0]?.diff.length)).not.toContain(1);
    expect(changes.others.map((entry) => entry.target)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  test("a requirement is a comment target named by its new name", () => {
    const living = [
      items.capability("a", capability("alpha")),
      items.requirement("r1", requirement("a", "Old name", 1)),
    ];
    const [group] = specChanges(living, [
      ops.requirement("r1", "change", requirement("a", "New name", 1)),
    ]).capabilities;
    const [entry] = group?.requirements ?? [];
    expect([entry?.target, entry?.label]).toEqual(["requirement/r1", "New name"]);
  });

  test("a superseding decision is named, never shown by id", () => {
    const decision = (number: number, title: string) => ({
      number,
      title,
      body: "B.",
      status: "accepted" as const,
      supersededBy: null,
    });
    const living = [
      items.decision("d1", decision(1, "Use files")),
      items.decision("d2", decision(2, "Use rows")),
    ];
    const superseded = (by: string) =>
      specChanges(living, [
        ops.decision("d1", "change", {
          ...decision(1, "Use files"),
          status: "superseded",
          supersededBy: docId(by),
        }),
      ]).others[0];
    expect(fields(superseded("d2"))?.at(-1)).toEqual(["Superseded by", "Use rows"]);
    expect(fields(superseded("gone"))?.at(-1)).toEqual(["Superseded by", "a decision"]);
  });
});

describe("a requirement of a removed capability", () => {
  const living = [
    items.capability("a", capability("alpha")),
    items.capability("z", capability("zeta")),
    items.requirement("r1", requirement("a", "One", 1)),
    items.requirement("r2", requirement("a", "Two", 2)),
  ];

  test("is changed when moved out of it and removed when changed inside it", () => {
    const changes = specChanges(living, [
      ops.requirement("r1", "change", requirement("z", "One", 1)),
      ops.requirement("r2", "change", requirement("a", "Two", 2, "Other.")),
      ops.capability("a", "remove", null),
    ]);
    expect(
      changes.capabilities.map((group) => [group.name, group.requirements.map(summary)]),
    ).toEqual([
      ["alpha", [["removed", "Two"]]],
      ["zeta", [["changed", "One"]]],
    ]);
  });
});

describe("an operation under a removed capability", () => {
  test("an added requirement still has its entry", () => {
    const changes = specChanges(
      [items.capability("a", capability("alpha"))],
      [
        ops.capability("a", "remove", null),
        ops.requirement("r1", "add", requirement("a", "Orphan", 1)),
      ],
    );
    expect(changes.capabilities.map((group) => group.requirements.map(summary))).toEqual([
      [["new", "Orphan"]],
    ]);
  });
});
