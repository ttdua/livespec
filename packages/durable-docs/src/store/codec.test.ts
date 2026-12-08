import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { decodeBases } from "./codec.ts";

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
