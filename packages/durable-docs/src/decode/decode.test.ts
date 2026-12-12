import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { DocKind } from "../domain/records.ts";
import { decodeStored, decodeWrite } from "./decode.ts";

const doc1 = idOf("doc", "doc-1");
const req = { capabilityId: doc1, name: "Per-IP cap", text: "The API SHALL cap.", scenarios: [] };

// A kind outside DocKind, as untrusted callers can send; method bivariance avoids a cast.
type AnyKindDecoder = { decode(kind: string, raw: unknown): ReturnType<typeof decodeWrite> };
const anyKind: AnyKindDecoder = {
  decode(kind: DocKind, raw: unknown) {
    return decodeWrite(kind, raw);
  },
};
const decodeAnyKind = (kind: string, raw: unknown) => anyKind.decode(kind, raw);

describe("decodeWrite", () => {
  test("valid requirement", () => {
    const r = decodeWrite("requirement", req);
    expect(r.ok).toBe(true);
  });

  test("capability name must be kebab-case", () => {
    const r = decodeWrite("capability", { name: "Rate_Limit", purpose: "", paths: [] });
    expect(r).toMatchObject({ ok: false, error: { code: "invalid-op" } });
  });

  test("wrong field type", () => {
    const r = decodeWrite("capability", { name: "rate", purpose: "", paths: "x" });
    expect(r).toMatchObject({ ok: false, error: { code: "invalid-op" } });
  });

  test("unknown kind", () => {
    const r = decodeAnyKind("nope", {});
    expect(r).toMatchObject({ ok: false, error: { code: "invalid-op" } });
  });

  test("decision status draft", () => {
    const r = decodeWrite("decision", {
      title: "t",
      body: "b",
      status: "draft",
      supersededBy: null,
    });
    expect(r).toMatchObject({ ok: false, error: { code: "invalid-op" } });
  });

  test("line break in requirement name", () => {
    const r = decodeWrite("requirement", { ...req, name: "a\nb" });
    expect(r).toMatchObject({ ok: false, error: { code: "invalid-op" } });
  });

  test("line break in WHEN line", () => {
    const r = decodeWrite("requirement", {
      ...req,
      // oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
      scenarios: [{ name: "s", when: ["a\nb"], then: ["c"] }],
    });
    expect(r).toMatchObject({ ok: false, error: { code: "invalid-op" } });
  });

  test("text fields are CRLF-normalised", () => {
    const r = decodeWrite("requirement", { ...req, text: "a\r\nb" });
    expect(r.ok && r.value.text).toBe("a\nb");
    const p = decodeWrite("product", { text: "x\r\ny" });
    expect(p.ok && p.value.text).toBe("x\ny");
  });

  test("lone CR is normalised to LF", () => {
    const p = decodeWrite("product", { text: "a\rb\r\nc" });
    expect(p.ok && p.value.text).toBe("a\nb\nc");
  });

  test("write content ignores position as an unknown extra", () => {
    const r = decodeWrite("requirement", { ...req, position: 9 });
    expect(r.ok && "position" in r.value).toBe(false);
  });
});

describe("decodeStored", () => {
  test("requirement requires position", () => {
    expect(decodeStored("requirement", req).ok).toBe(false);
    expect(decodeStored("requirement", { ...req, position: 2 }).ok).toBe(true);
  });

  test("decision number is optional", () => {
    const base = { title: "t", body: "b", status: "accepted", supersededBy: null };
    expect(decodeStored("decision", base).ok).toBe(true);
    expect(decodeStored("decision", { ...base, number: 3 })).toMatchObject({
      ok: true,
      value: { number: 3 },
    });
    expect(decodeStored("decision", { ...base, number: "3" }).ok).toBe(false);
  });
});
