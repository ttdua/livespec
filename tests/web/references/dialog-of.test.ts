import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { dialogOf } from "../../../apps/web/src/lib/features/references/domain/dialog-of.ts";
import { referenceOf } from "../../../apps/web/src/lib/features/references/domain/reference-of.ts";
import { formatSpecDialogId } from "../../../apps/web/src/lib/features/specs/domain.ts";

const P = idOf("project", "p1");
const all = () => true;
const id = (doc: string) => formatSpecDialogId(P, idOf("doc", doc));

describe("dialogOf", () => {
  test.each([
    [
      { kind: "requirement", id: "d1" },
      { kind: "spec-requirement", id: id("d1") },
    ],
    [
      { kind: "capability", id: "d1" },
      { kind: "spec-capability", id: id("d1") },
    ],
    [
      { kind: "document", id: "product:d1" },
      { kind: "spec-product", id: id("d1") },
    ],
    [
      { kind: "document", id: "constraints:d1" },
      { kind: "spec-constraints", id: id("d1") },
    ],
    [
      { kind: "document", id: "decision:d1" },
      { kind: "spec-decision", id: id("d1") },
    ],
    [
      { kind: "document", id: "term:d1" },
      { kind: "spec-term", id: id("d1") },
    ],
    [
      { kind: "request", id: "r1" },
      { kind: "request", id: "r1" },
    ],
    [
      { kind: "change", id: "c1" },
      { kind: "change", id: "c1" },
    ],
    [
      { kind: "unit", id: "u1" },
      { kind: "unit", id: "u1" },
    ],
    [
      { kind: "shaping", id: "sh1" },
      { kind: "shaping", id: "sh1" },
    ],
    [
      { kind: "session", id: "s1" },
      { kind: "session", id: "s1" },
    ],
  ] as const)("%o", (ref, dialog) => {
    expect(dialogOf({ ...ref, version: 1 }, P, all)).toEqual(dialog);
  });

  test("undefined when the dialog kind is not registered", () => {
    expect(dialogOf({ kind: "change", id: "c1", version: 1 }, P, () => false)).toBeUndefined();
  });
  test("undefined for kinds without a dialog and malformed documents", () => {
    expect(dialogOf({ kind: "issue", id: "12", version: 1 }, P, all)).toBeUndefined();
    expect(dialogOf({ kind: "document", id: "other:d1", version: 1 }, P, all)).toBeUndefined();
    expect(dialogOf({ kind: "document", id: "nocolon", version: 1 }, P, all)).toBeUndefined();
  });
  test("a scenario opens the dialog of its requirement", () => {
    expect(dialogOf({ kind: "scenario", id: "d1:0123456789abcdef", version: 1 }, P, all)).toEqual({
      kind: "spec-requirement",
      id: id("d1"),
    });
  });
  test("undefined for a scenario id that names no requirement", () => {
    expect(dialogOf({ kind: "scenario", id: "sc-fixture", version: 1 }, P, all)).toBeUndefined();
  });
  test("is the inverse of referenceOf", () => {
    const dialog = { kind: "spec-decision", id: id("d9") };
    const ref = referenceOf(dialog);
    expect(ref && dialogOf(ref, P, all)).toEqual(dialog);
  });
});
