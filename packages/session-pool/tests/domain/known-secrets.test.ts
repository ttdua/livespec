import { describe, expect, test } from "bun:test";
import { withoutSecrets } from "../../src/domain/known-secrets.ts";

describe("withoutSecrets", () => {
  test("a short secret inside a part of a longer one does not split it", () => {
    const secrets = ["1", "sk-live1abcdefXYZ"];
    expect(withoutSecrets("The key is sk-live1abcdef", secrets)).toBe("The key is ***");
    expect(withoutSecrets("e1abcdefXYZ was rejected", secrets)).toBe("*** was rejected");
  });

  test("overlapping secrets leave no tail", () => {
    expect(withoutSecrets("got abcdefghijklmnop", ["abcdefgh", "efghijklmnop"])).toBe("got ***");
  });

  test("a secret that overlaps itself is replaced whole", () => {
    expect(withoutSecrets("x aaa y", ["aa"])).toBe("x *** y");
  });

  test("a part merged with a whole secret is replaced", () => {
    expect(withoutSecrets("got abcdefgh1234", ["abcd", "efgh12345678"])).toBe("got ***");
  });

  test("a part alone is removed", () => {
    expect(withoutSecrets("The key is s3cret-", ["s3cret-value"])).toBe("The key is ");
  });

  test.each([
    ["CRLF in the message", "key:\nline-one-secret\r\nline-two-secret", "\n"],
    ["CRLF in the secret", "key:\nline-one-secret\nline-two-secret", "\r\n"],
  ])("a secret of several lines is replaced: %s", (_name, message, ending) => {
    const secret = `line-one-secret${ending}line-two-secret`;
    expect(withoutSecrets(message, [secret])).toBe("key:\n***");
  });

  test.each([[[]], [[""]]])("text without secrets is unchanged: %j", (secrets: string[]) => {
    expect(withoutSecrets("nothing to hide", secrets)).toBe("nothing to hide");
  });

  test("a secret stored with surrounding whitespace is found inside a message", () => {
    expect(withoutSecrets("key sk-abcdef here", ["sk-abcdef\n"])).toBe("key *** here");
  });

  test("a secret of only whitespace is ignored", () => {
    expect(withoutSecrets("nothing  to\nhide", ["  ", "\n"])).toBe("nothing  to\nhide");
  });
});
