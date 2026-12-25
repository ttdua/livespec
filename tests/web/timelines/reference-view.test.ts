import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { formatReference, type Reference } from "@livespec/references";
import { formatSpecDialogId } from "../../../apps/web/src/lib/features/specs/domain.ts";
import {
  referenceView,
  relatedKindLabel,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";

const all = () => true;
const view = (reference: Reference, has: (kind: string) => boolean = all) =>
  referenceView("p1", { label: "x", ref: formatReference(reference) }, has);

test("an indexed item is a chip", () => {
  for (const kind of ["change", "shaping", "unit", "request"] as const) {
    const reference = { kind, id: "12", version: 1 };
    expect(view(reference)).toEqual({ kind: "chip", reference });
  }
});

test("a forge item is a chip of its own, which livespec events do not refresh", () => {
  for (const kind of ["issue", "pull-request"] as const) {
    const reference = { kind, id: "12", version: 1 };
    expect(view(reference)).toEqual({ kind: "forge-chip", reference });
  }
});

test("a living spec item opens its dialog, as the index does not hold it", () => {
  const id = formatSpecDialogId(idOf("project", "p1"), idOf("doc", "d1"));
  expect(view({ kind: "requirement", id: "d1", version: 2 })).toEqual({
    kind: "dialog",
    itemKind: "requirement",
    ref: { kind: "spec-requirement", id },
  });
  expect(view({ kind: "document", id: "term:d1", version: 2 })).toMatchObject({
    ref: { kind: "spec-term", id },
  });
});

test("what leads nowhere is text", () => {
  expect(referenceView("p1", { label: "Cap per IP (add)" }, all)).toEqual({ kind: "text" });
  expect(referenceView("p1", { label: "x", ref: "nonsense" }, all)).toEqual({ kind: "text" });
  expect(view({ kind: "requirement", id: "d1", version: 2 }, () => false)).toEqual({
    kind: "text",
  });
});

test("a related row names its kind in words", () => {
  expect(relatedKindLabel("shaping-finding")).toBe("finding");
  expect(relatedKindLabel("session")).toBe("session");
});

test("the kind an item carries is the wording of both the button and the text", () => {
  const ref = formatReference({ kind: "document", id: "term:d1", version: 2 });
  const item = { label: "Cap (change)", ref, itemKind: "glossary term" };
  expect(referenceView("p1", item, all)).toMatchObject({
    kind: "dialog",
    itemKind: "glossary term",
  });
  expect(referenceView("p1", item, () => false)).toEqual({
    kind: "text",
    itemKind: "glossary term",
  });
  expect(referenceView("p1", { label: "Cap (add)", itemKind: "requirement" }, all)).toEqual({
    kind: "text",
    itemKind: "requirement",
  });
});
