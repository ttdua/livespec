import { describe, expect, test } from "bun:test";
import { scrubText } from "@livespec/telemetry";
import { tokenWords } from "../../src/domain/token-words.ts";

const words = (text: string) =>
  tokenWords(text, scrubText).map(({ start, end }) => text.slice(start, end));

describe("tokenWords", () => {
  test("a word in a token format is found", () => {
    const token = `ghp_${"a".repeat(36)}`;
    expect(tokenWords(`use ${token} now`, scrubText)).toEqual([{ start: 4, end: 44 }]);
  });

  test.each([
    ["sent Bearer abc.def ok"],
    ["sent token abc.def ok"],
    ["sent token\nabc.def ok"],
    ["sent token `abc.def` ok"],
    ["sent token ~~~abc.def~~~ ok"],
  ])("the value of a two-word format is found: %j", (text) => {
    expect(words(text)).toEqual(["abc.def"]);
  });

  test("one or two tildes belong to the word", () => {
    expect(words("Bearer abc~def~~ghi ok")).toEqual(["abc~def~~ghi"]);
  });

  test("three or more tildes end a word", () => {
    expect(words("Bearer abc.def~~~ghi")).toEqual(["abc.def"]);
  });

  test("quote marks are no words", () => {
    expect(words("sent Bearer\n> >> abc.def ok")).toEqual(["abc.def"]);
  });

  test("each value after a keyword is found", () => {
    expect(words("Bearer token abc.def")).toEqual(["token", "abc.def"]);
  });

  test("only the word after the keyword is found", () => {
    expect(words("the token is expired and this is it")).toEqual(["is"]);
  });

  test("plain words are not found", () => {
    expect(words("nothing to hide here")).toEqual([]);
  });
});
