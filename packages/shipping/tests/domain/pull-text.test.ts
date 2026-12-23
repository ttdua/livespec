import { describe, expect, test } from "bun:test";
import { pullText } from "../../src/domain/pull-text.ts";

const text = (patch: Partial<Parameters<typeof pullText>[0]> = {}) =>
  pullText({
    name: "per-ip-cap",
    summary: "Cap requests per IP",
    deltaLines: [],
    issues: [],
    ...patch,
  });

const CLOSING = /\b(close[sd]?|fix(es|ed)?|resolve[sd]?)\b\s*:?\s*(#\d|[\w.-]+\/[\w.-]+#\d|http)/i;

describe("pull request text", () => {
  test("Standard description", () => {
    const out = text({ deltaLines: ["- Added requirement: Per-IP cap"], issues: [20, 12] });
    expect(out).toEqual({
      title: "per-ip-cap: Cap requests per IP",
      body: "Cap requests per IP\n\n- Added requirement: Per-IP cap\n\nRefs #12\nRefs #20",
      refs: "Refs #12\nRefs #20",
    });
  });

  test("Closing keyword is defused", () => {
    const summary =
      "Fixes: #12, closes acme/api#7 and Resolved https://github.com/acme/api/issues/9";
    const { title, body } = text({ summary });
    expect(body).toContain("Refs #12");
    expect(body).toContain("Refs acme/api#7");
    expect(body).toContain("Refs https://github.com/acme/api/issues/9");
    expect(body).not.toMatch(CLOSING);
    expect(title).not.toMatch(CLOSING);
  });

  test("Change without a delta or issues", () => {
    const { body, refs } = text();
    expect(body).toBe("Cap requests per IP\n\nNo spec change.");
    expect(refs).toBe("");
  });

  test.each([
    "close",
    "closes",
    "closed",
    "fix",
    "fixes",
    "fixed",
    "resolve",
    "resolves",
    "resolved",
  ])("%s is defused in any case, with and without a colon", (word) => {
    for (const written of [word, word.toUpperCase()]) {
      for (const [gap, left] of [
        [" ", " "],
        [": ", " "],
        [":", " "],
        ["", " "],
        [" : ", " : "],
        ["\n", "\n"],
      ]) {
        expect(text({ summary: `It ${written}${gap}#12` }).body).toStartWith(`It Refs${left}#12\n`);
      }
    }
  });

  test("Closing keyword in markup", () => {
    const summary = "**Fixes** #12, Fixes GH-9 and closes <https://github.com/acme/api/issues/7>";
    const { body } = text({ summary });
    expect(body).toStartWith(
      "**Refs** #12, Refs GH-9 and Refs <https://github.com/acme/api/issues/7>\n",
    );
  });

  test.each([
    ["Fixes GH-12", "Refs GH-12"],
    ["fixes gh-12", "Refs gh-12"],
    ["**Fixes** #12", "**Refs** #12"],
    ["__Fixes__ #12", "__Refs__ #12"],
    ["_Fixes_ #12", "_Refs_ #12"],
    ["Fixes <https://github.com/o/r/issues/9>", "Refs <https://github.com/o/r/issues/9>"],
    ["Fixes [#12](https://x.test/a)", "Refs [#12](https://x.test/a)"],
    ["Fixes **#12**", "Refs **#12**"],
    ["**Fixes:** #12", "**Refs** #12"],
    ["Fixes (acme/api#7)", "Refs (acme/api#7)"],
    ["Fixes:GH-9", "Refs GH-9"],
    ["fix:https://github.com/o/r/pull/9", "Refs https://github.com/o/r/pull/9"],
    ["the fix_#1 note", "the Refs_#1 note"],
    [`Fixes${" ".repeat(11)}#12`, `Refs${" ".repeat(11)}#12`],
    [`fix ${"-".repeat(198)} #1`, `Refs ${"-".repeat(198)} #1`],
  ])("%p is defused", (summary, written) => {
    expect(text({ summary }).body).toStartWith(`${written}\n`);
  });

  test.each([
    "prefixes #12",
    "Fix the parser",
    "fixed 12 bugs",
    "fix the bug in #12",
    "fixtures/x#1 changed",
    "2fix #1",
    `fix ${"-".repeat(199)} #1`,
  ])("%p is unchanged", (summary) => {
    expect(text({ summary }).body).toStartWith(`${summary}\n`);
  });

  test("an issue listed twice gets one Refs line", () => {
    expect(text({ issues: [20, 12, 20, 12] }).refs).toBe("Refs #12\nRefs #20");
  });

  test("a keyword in a spec item name is defused", () => {
    const { body } = text({ deltaLines: ["- Added requirement: Fixes #3"] });
    expect(body).toContain("- Added requirement: Refs #3");
  });

  test("a 300-character first line gives a title of 120 characters", () => {
    const { title } = text({ summary: `${"x".repeat(300)}\nsecond` });
    expect(Array.from(title)).toHaveLength(120);
    expect(title).toStartWith("per-ip-cap: xxx");
    expect(title).toEndWith("…");
  });

  test("a title of exactly 120 characters is not cut", () => {
    const summary = "x".repeat(120 - "per-ip-cap: ".length);
    expect(text({ summary }).title).toBe(`per-ip-cap: ${summary}`);
  });

  test.each(["", "  \n "])("an empty summary gives the change name alone", (summary) => {
    expect(text({ summary })).toEqual({
      title: "per-ip-cap",
      body: "No spec change.",
      refs: "",
    });
  });

  test("a long summary of keywords and links is handled quickly", () => {
    const summary = `${"fix ".repeat(20_000)}${"fix:https://a/".repeat(20_000)}fix${" ".repeat(100_000)}x`;
    expect(text({ summary }).body).toContain("No spec change.");
  });
});
