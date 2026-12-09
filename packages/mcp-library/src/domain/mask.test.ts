import { describe, expect, test } from "bun:test";
import { maskSecrets } from "./mask.ts";

describe("maskSecrets", () => {
  test("masks every occurrence", () => {
    expect(maskSecrets("tok and tok", ["tok"])).toBe("*** and ***");
  });
  test("masks short values", () => {
    expect(maskSecrets("xaby ab", ["ab"])).toBe("x***y ***");
  });
  test("ignores empty values and masks longest first", () => {
    expect(maskSecrets("abc", [""])).toBe("abc");
    expect(maskSecrets("abcd", ["ab", "abcd"])).toBe("***");
  });
});
