import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { referenceOf } from "../../../apps/web/src/lib/features/references/domain/reference-of.ts";
import { formatSpecDialogId } from "../../../apps/web/src/lib/features/specs/domain.ts";

const P = idOf("project", "p1");
const spec = (kind: string, doc: string) => ({ kind, id: formatSpecDialogId(P, idOf("doc", doc)) });

describe("referenceOf", () => {
  test("a requirement dialog gives the requirement with the doc id", () => {
    expect(referenceOf(spec("spec-requirement", "d1"))).toEqual({
      kind: "requirement",
      id: "d1",
      version: 1,
    });
  });
  test("capability and documents", () => {
    expect(referenceOf(spec("spec-capability", "d2"))?.kind).toBe("capability");
    expect(referenceOf(spec("spec-product", "d3"))).toEqual({
      kind: "document",
      id: "product:d3",
      version: 1,
    });
    expect(referenceOf(spec("spec-term", "d4"))?.id).toBe("term:d4");
  });
  test("kinds equal to reference kinds map directly", () => {
    expect(referenceOf({ kind: "change", id: "c1" })).toEqual({
      kind: "change",
      id: "c1",
      version: 1,
    });
  });
  test("a spec dialog references the version it shows", () => {
    expect(referenceOf(spec("spec-requirement", "d1"), 3)?.version).toBe(3);
    expect(referenceOf(spec("spec-term", "d4"), 3)?.version).toBe(3);
  });
  test("a change or Shaping dialog references the version it shows", () => {
    expect(referenceOf({ kind: "change", id: "c1" }, 3)?.version).toBe(3);
    expect(referenceOf({ kind: "shaping", id: "sh1" }, 3)?.version).toBe(3);
  });
  test("a Shaping dialog gives the Shaping", () => {
    expect(referenceOf({ kind: "shaping", id: "sh1" })).toEqual({
      kind: "shaping",
      id: "sh1",
      version: 1,
    });
  });
  test("an unknown kind or a malformed spec id gives undefined", () => {
    expect(referenceOf({ kind: "chat", id: "p1" })).toBeUndefined();
    expect(referenceOf({ kind: "spec-requirement", id: "nope" })).toBeUndefined();
  });
});
