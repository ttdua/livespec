import { expect, test } from "bun:test";
import { directiveFindings } from "../../../scripts/lint/exceptions/directives.ts";

const WHOLE = "the covered line must hold the whole statement";
const ALONE = "the comment must stand alone on its line";

const refusals = (file: string, source: string): (string | undefined)[] =>
  directiveFindings(file, source).map((finding) => finding.refusal);

const nextLine = (row: string): string => `// oxlint-disable-next-line a\n${row}`;
const goNextLine = (row: string): string => `//nolint:errcheck\n${row}`;

test.each([
  "return ok(raw as Id<K>);",
  "trx as unknown as Transaction<OutboxTables>,",
  "return [...list] as readonly Projector<DB, E>[];",
  "then: v.array(line),",
  "} catch {}",
  "} catch (error) {}",
  "});",
  `f("a", 'b');`,
  "map((x) => x as A<B>),",
])("a whole line can be approved: %s", (row) => {
  expect(refusals("a.ts", nextLine(row))).toEqual([undefined]);
});

test.each([
  "export const x = raw as {",
  "console.log(",
  "db",
  "x = a as { b }",
  "x as Map<string,",
  "x as Map<() => void,",
  'x = { a: "}",',
  "x = raw as { // },",
  "f(`a`);",
  "x = a / b;",
  "} else {",
  "f(a];",
  "don't {,",
  'f("a);',
])("a line that may go on cannot be approved: %s", (row) => {
  expect(refusals("a.ts", nextLine(row))).toEqual([WHOLE]);
});

test.each(["f()", "return err", "x := []int{1}", 's := "a"', "a,"])(
  "a whole Go line can be approved: %s",
  (row) => {
    expect(refusals("a.go", goNextLine(row))).toEqual([undefined]);
  },
);

test.each(["func f() {", "x := a +", "x := a.", "f();"])(
  "a Go line that may go on cannot be approved: %s",
  (row) => {
    expect(refusals("a.go", goNextLine(row))).toEqual([WHOLE]);
  },
);

test.each(["", "\n\n", "// only a comment", "\n// more\n"])(
  "a directive with no code after it cannot be approved: %j",
  (rest) => {
    expect(refusals("a.ts", `// @ts-ignore\n${rest}`)).toEqual([WHOLE]);
  },
);

test.each([
  ["a.ts", "// @ts-ignore\nx = {"],
  ["a.ts", "// @ts-expect-error\nx = {"],
  ["a.ts", "// eslint-disable-next-line a\nx = {"],
  ["a.ts", "x = { // oxlint-disable-line a"],
  ["a.ts", "f(x) /* eslint-disable-line a */"],
  ["a.ts", "/* oxlint-disable-line a */"],
  ["a.ts", "f(x) //* oxlint-disable-line a */ ;"],
  ["a.ts", "f(x) /**/ // oxlint-disable-line a */ ;"],
  ["a.go", "f( //nolint:errcheck"],
])("in %s the covered line of %j is not whole", (file, source) => {
  expect(refusals(file, source)).toEqual([WHOLE]);
});

test.each([
  ["a.ts", "f(); // oxlint-disable-line a -- see { below"],
  ["a.ts", "/* oxlint-disable-line a */ f();"],
  ["a.ts", "f(a, /* oxlint-disable-line a */ b);"],
  ["a.go", "f() //nolint:errcheck // {"],
])("in %s the covered line of %j is whole", (file, source) => {
  expect(refusals(file, source)).toEqual([undefined]);
});

test.each(["// @ts-ignore\u2028x = {\nf();", "x = { // oxlint-disable-next-line a\nf();"])(
  "a directive beside code is refused before its covered line is judged: %j",
  (source) => {
    expect(refusals("a.ts", source)).toEqual([ALONE]);
  },
);

test("a line end of the type check behind the name in a block comment cannot be approved", () => {
  expect(refusals("a.ts", "/* @ts-ignore\u2028x */\nf();")).toEqual([WHOLE]);
});

test("code after a comment glued to the end of another is part of the covered line", () => {
  expect(refusals("a.ts", "f(); /**//* oxlint-disable-line a */ x = {")).toEqual([WHOLE]);
});

test("a line end of the type check after a line directive cannot be approved", () => {
  expect(refusals("a.ts", "f(); // oxlint-disable-line a -- r\u2028x = {")).toEqual([WHOLE]);
  expect(refusals("a.ts", "f(a);\u2028// oxlint-disable-line a")).toEqual([WHOLE]);
});

test("an element that ends in a slash and a bracket cannot be approved in svelte markup", () => {
  const source = "<!-- oxlint-disable-next-line a -->\n<p/>";
  expect(refusals("a.svelte", source)).toEqual([WHOLE]);
});
