import { expect, test } from "bun:test";
import {
  DOCUMENT_TYPES,
  documentReferenceId,
  parseDocumentReferenceId,
  requirementOfScenario,
} from "../../src/references/index.ts";

test("a document id is its type and item id, and parses back", () => {
  expect(documentReferenceId("term", "d1")).toBe("term:d1");
  for (const type of DOCUMENT_TYPES) {
    expect(parseDocumentReferenceId(documentReferenceId(type, "d1"))).toEqual({
      type,
      itemId: "d1",
    });
  }
});

test("a document id is cut at its first colon", () => {
  expect(parseDocumentReferenceId("term:a:b")).toEqual({ type: "term", itemId: "a:b" });
});

test.each(["other:d1", "nocolon", "term:", "terms"])("%s names no document", (id) => {
  expect(parseDocumentReferenceId(id)).toBeUndefined();
});

test("a scenario id names its requirement", () => {
  expect(requirementOfScenario("d1:0123456789abcdef")).toBe("d1");
  expect(requirementOfScenario("a:b:0123456789abcdef")).toBe("a:b");
});

test.each(["sc-fixture", ":x"])("%s names no requirement", (id) => {
  expect(requirementOfScenario(id)).toBeUndefined();
});
