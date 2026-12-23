import { describe, expect, test } from "bun:test";
import { file } from "../testing/files.ts";
import { testCodec } from "../testing/test-codec.ts";
import { contentHash } from "../../src/domain/content-hash.ts";

describe("contentHash", () => {
  test("order of files does not matter", () => {
    const a = file("a.md", "1");
    const b = file("b.md", "2");
    expect(contentHash([a, b], testCodec)).toBe(contentHash([b, a], testCodec));
  });

  test("paths sort by UTF-8 bytes", () => {
    // U+FF5E (EF BD 9E) sorts after U+1F600 (F0 ..) by code unit but before it by bytes.
    const hi = file("\uFF5E", "1");
    const emoji = file("\u{1F600}", "2");
    const bytes = new Uint8Array([
      ...new Uint8Array([0, 0, 0, 3]),
      ...new TextEncoder().encode("\uFF5E"),
      0,
      0,
      0,
      1,
      49,
      0,
      0,
      0,
      4,
      ...new TextEncoder().encode("\u{1F600}"),
      0,
      0,
      0,
      1,
      50,
    ]);
    expect(contentHash([emoji, hi], testCodec)).toBe(testCodec.sha256(bytes));
  });

  test("moving a byte between path and content changes the hash", () => {
    expect(contentHash([file("ab", "c")], testCodec)).not.toBe(
      contentHash([file("a", "bc")], testCodec),
    );
  });

  test("Hash ignores the source", () => {
    const one = [file("SKILL.md", "x"), file("b/c.md", "y")];
    const two = [file("b/c.md", "y"), file("SKILL.md", "x")];
    expect(contentHash(one, testCodec)).toBe(contentHash(two, testCodec));
  });
});
