import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { decodeBases, decodeVersionContent } from "../../src/store/codec.ts";

describe("decodeBases", () => {
  test("accepts well-formed bases", () => {
    expect(decodeBases("docs_delta_ops", "i", '[{"itemId":"r","version":2}]')).toEqual([
      { itemId: idOf("doc", "r"), version: 2 },
    ]);
  });

  test.each([
    "{}",
    "[1]",
    '[{"itemId":"","version":1}]',
    '[{"itemId":"r","version":0}]',
    '[{"itemId":"r","version":1.5}]',
    '[{"itemId":"r"}]',
  ])("rejects %s naming table and item", (json) => {
    expect(() => decodeBases("docs_delta_ops", "item-9", json)).toThrow(/docs_delta_ops item-9/);
  });
});

describe("decodeVersionContent", () => {
  const decision = { title: "t", body: "b", status: "accepted", supersededBy: null };

  test("a stored decision version has its number", () => {
    const json = JSON.stringify({ ...decision, number: 2 });
    expect(decodeVersionContent("d1", "decision", json)).toMatchObject({
      kind: "decision",
      content: { number: 2 },
    });
  });

  test("a stored decision version without a number is refused, naming the item", () => {
    expect(() => decodeVersionContent("d1", "decision", JSON.stringify(decision))).toThrow(
      /docs_versions d1: stored content is invalid: number/,
    );
  });
});
