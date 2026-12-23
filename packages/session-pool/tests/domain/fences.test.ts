import { describe, expect, test } from "bun:test";
import { withoutFences } from "../../src/domain/fences.ts";

const F = "```";
const T = "~~~";
const cases: readonly (readonly [name: string, text: string, keepsTail: boolean])[] = [
  ["indented under a list item", `- a\n  ${F}\n  ERROR 42\n  ${F}\nb`, true],
  ["quoted", `> ${F}\n> ERROR 42\n> ${F}\nb`, true],
  ["opened after text", `Log: ${F}\nERROR 42\n${F}\nb`, false],
  ["longer fence around an inner pair", `${F}\`\n${F}\nERROR 42\n${F}\n${F}\`\nb`, true],
  ["tildes around backticks", `${T}\n${F}\nERROR 42\n${T}\nb`, true],
  ["inline run before a real fence", `Use ${F}bun test${F} here:\n${F}\nERROR 42\n${F}`, false],
  ["CRLF fences are removed", `a\r\n${F}\r\nERROR 42\r\n${F}\r\nb`, true],
  ["quoted fence inside a block", `${F}\n> ${F}\nERROR 42\n${F}`, false],
  ["indented fence inside a block", `${F}py\ndef f():\n    ${F}\nERROR 42\n${F}`, false],
  ["quoted block left open", `> ${F}\n> x\n\n${F}\nERROR 42\n${F}`, false],
  ["nested block with a language", `${F}md\n${F}js\nx\n${F}\nERROR 42\n${F}`, false],
];

describe("withoutFences", () => {
  test.each(cases)("Unusual fences are removed: %s", (_name, text) => {
    expect(withoutFences(text).text).not.toContain("ERROR 42");
  });

  test.each(cases.filter(([, , keepsTail]) => keepsTail))(
    "text after the block is kept: %s",
    (_name, text) => {
      expect(withoutFences(text).text.endsWith("b")).toBe(true);
    },
  );

  test("a block left open is reported", () => {
    expect(withoutFences(`Log:\n${F}`).open).toBe(true);
    expect(withoutFences(`> ${F}\n> ERROR 42\n> ${F}\nb`).open).toBe(false);
  });

  test("an inline run never closes", () => {
    expect(withoutFences(`Use ${F}x${F}\n${F}`).open).toBe(true);
  });

  test("a longer run of the same character closes the block", () => {
    expect(withoutFences(`${F}\nERROR 42\n${F}\`  \nb`)).toEqual({ text: "\nb", open: false });
  });

  test("text before the first run of a line is kept", () => {
    expect(withoutFences(`Log: ${F}\nERROR 42`)).toEqual({ text: "Log: ", open: true });
  });
});
