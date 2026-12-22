import { describe, expect, test } from "bun:test";
import { maskSecrets } from "../../src/domain/mask.ts";

describe("maskSecrets", () => {
  test("masks every occurrence", () => {
    expect(maskSecrets("tok and tok", ["tok"])).toBe("*** and ***");
  });
  test("masks short values", () => {
    expect(maskSecrets("xaby ab", ["ab"])).toBe("x***y ***");
  });
  test("masks values that hold regex or mask characters in one pass", () => {
    expect(maskSecrets("a* *", ["*", "a*"])).toBe("*** ***");
  });
  test("ignores empty values and masks longest first", () => {
    expect(maskSecrets("abc", [""])).toBe("abc");
    expect(maskSecrets("abcd", ["ab", "abcd"])).toBe("***");
  });
});
