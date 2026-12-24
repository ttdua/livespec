import { expect, test } from "bun:test";
import { referenceVersion } from "../../src/domain/reference-version.ts";

const kinds = <K extends string>(...list: K[]) => list.map((kind) => ({ kind }));

test("a Shaping without rows is at version 1", () => {
  expect(referenceVersion([])).toBe(1);
});

test("new sources, related issues and findings raise the version", () => {
  expect(
    referenceVersion(kinds("sources-added", "related-issues-recorded", "findings-recorded")),
  ).toBe(4);
});

test("progress, the brief and review decisions do not raise the version", () => {
  expect(
    referenceVersion(
      kinds(
        "opened",
        "activated",
        "progress",
        "brief-submitted",
        "changes-requested",
        "approved",
        "declined",
      ),
    ),
  ).toBe(1);
});
