import { describe, expect, test } from "bun:test";
import * as v from "valibot";
import { writtenContentSchemas } from "../../src/content/index.ts";
import { decodeWrite } from "../../src/decode/decode.ts";
import { DOC_KINDS, type DocKind } from "../../src/domain/records.ts";
import { content } from "../services/harness.ts";
import { idOf } from "@livespec/contracts";

const CAPABILITY = idOf("doc", "cap-1");

const VALID: { [K in DocKind]: unknown } = {
  capability: content.capability("rate-limit", "Caps.\r\n"),
  requirement: content.requirement(CAPABILITY),
  product: content.text("A product.  "),
  constraints: content.text(),
  "glossary-term": content.term(),
  decision: content.decision(),
};

function issuePaths(kind: DocKind, raw: unknown): readonly (string | null)[] {
  const parsed = v.safeParse(writtenContentSchemas[kind], raw);
  return (parsed.issues ?? []).map((issue) => v.getDotPath(issue));
}

describe("writtenContentSchemas", () => {
  test("Unknown key refused", () => {
    expect(issuePaths("glossary-term", { ...content.term(), owner: "me" })).toEqual(["owner"]);
  });

  test("Unknown key refused inside a scenario", () => {
    const requirement = content.requirement(CAPABILITY);
    const scenarios = requirement.scenarios.map((s) => ({ ...s, owner: "me" }));

    expect(issuePaths("requirement", { ...requirement, scenarios })).toEqual(["scenarios.0.owner"]);
  });

  test.each([...DOC_KINDS])("an unknown key of a %s is refused", (kind) => {
    const raw = { ...Object(VALID[kind]), owner: "me" };

    expect(issuePaths(kind, raw)).toEqual(["owner"]);
  });

  test.each([...DOC_KINDS])("a valid %s parses to what a delta write decodes", (kind) => {
    const decoded = decodeWrite(kind, VALID[kind]);

    expect(decoded).toEqual({
      ok: true,
      value: v.parse(writtenContentSchemas[kind], VALID[kind]),
    });
  });
});
