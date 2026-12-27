import { describe, expect, test } from "bun:test";
import * as v from "valibot";
import { DraftBuffer } from "../../../apps/web/src/lib/features/dialogs/domain.ts";
import { readStoredDraft } from "../../../apps/web/src/lib/features/dialogs/schemas/stored-draft.ts";

describe("draft buffer", () => {
  test("holds the latest value until taken", () => {
    const b = new DraftBuffer<number>();
    expect(b.set({ key: "fixture:a", value: 1 })).toBeUndefined();
    expect(b.set({ key: "fixture:a", value: 2 })).toBeUndefined();
    expect(b.take()).toEqual({ key: "fixture:a", value: 2 });
    expect(b.take()).toBeUndefined();
  });

  test("a value for another key hands back the pending one to save first", () => {
    const b = new DraftBuffer<number>();
    b.set({ key: "fixture:a", value: 1 });
    expect(b.set({ key: "fixture:b", value: 2 })).toEqual({ key: "fixture:a", value: 1 });
    expect(b.take()).toEqual({ key: "fixture:b", value: 2 });
  });

  test("drop discards the pending value", () => {
    const b = new DraftBuffer<number>();
    b.set({ key: "fixture:a", value: 1 });
    b.drop();
    expect(b.take()).toBeUndefined();
  });
});

describe("readStoredDraft", () => {
  const schema = v.object({ n: v.number() });

  test("a stored value that matches the schema is the draft", () => {
    expect(readStoredDraft(schema, { n: 1 })).toEqual({ n: 1 });
  });

  test("a stored value failing the schema reads as no draft", () => {
    expect(readStoredDraft(schema, { n: "x" })).toBeUndefined();
    expect(readStoredDraft(schema, null)).toBeUndefined();
    expect(readStoredDraft(schema, undefined)).toBeUndefined();
  });
});
