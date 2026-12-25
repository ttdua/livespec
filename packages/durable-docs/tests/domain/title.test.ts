import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { docItemTitle } from "../../src/domain/title.ts";

test("every kind has its title", () => {
  const capabilityId = idOf("doc", "c1");
  expect(
    docItemTitle({ kind: "capability", content: { name: "rate-limit", purpose: "", paths: [] } }),
  ).toBe("rate-limit");
  expect(
    docItemTitle({
      kind: "requirement",
      content: { capabilityId, name: "Per-IP cap", text: "", position: 0, scenarios: [] },
    }),
  ).toBe("Per-IP cap");
  expect(docItemTitle({ kind: "product", content: { text: "" } })).toBe("Product");
  expect(docItemTitle({ kind: "constraints", content: { text: "" } })).toBe("Constraints");
  expect(docItemTitle({ kind: "glossary-term", content: { term: "Unit", definition: "" } })).toBe(
    "Unit",
  );
  expect(
    docItemTitle({
      kind: "decision",
      content: {
        number: 1,
        title: "Use SQLite",
        body: "",
        status: "accepted",
        supersededBy: null,
      },
    }),
  ).toBe("1. Use SQLite");
});
