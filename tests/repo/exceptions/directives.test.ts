import { expect, test } from "bun:test";
import { directiveFindings } from "../../../scripts/lint/exceptions/directives.ts";
import type { Finding } from "../../../scripts/lint/exceptions/registry.ts";
import { openProject } from "../../../scripts/lint/exceptions/project.ts";
import { ROOT } from "../helpers.ts";

type Expected = { readonly content: string; readonly refusal?: string };

const shape = (finding: Finding): Expected =>
  finding.refusal === undefined
    ? { content: finding.content }
    : { content: finding.content, refusal: finding.refusal };

const LATE = "it covers the rest of the file";
const NO_END = "it has no fixed end";
const RULES = "it must name its rules";
const ONE_LINE = "the comment must stay on one line";
const WHOLE = "the covered line must hold the whole statement";
const ALONE = "the comment must stand alone on its line";

const cases: readonly (readonly [string, string, string, readonly Expected[]])[] = [
  [
    "next-line directive keeps the next code line",
    "a.ts",
    "// oxlint-disable-next-line no-console -- why\n  f();",
    [{ content: "// oxlint-disable-next-line no-console -- why\nf();" }],
  ],
  [
    "next-line directive keeps comments and drops blank lines up to the code",
    "a.ts",
    "// oxlint-disable-next-line no-console -- why\n\n// more\n  f();",
    [{ content: "// oxlint-disable-next-line no-console -- why\n// more\nf();" }],
  ],
  [
    "CRLF gives the same content as LF",
    "a.ts",
    "// oxlint-disable-next-line no-console -- why\r\n\r\n// more\r\n  f();\r\n",
    [{ content: "// oxlint-disable-next-line no-console -- why\n// more\nf();" }],
  ],
  [
    "line directive keeps its own code line",
    "a.ts",
    "f(); // eslint-disable-line no-console",
    [{ content: "f(); // eslint-disable-line no-console" }],
  ],
  [
    "a next-line comment over several rows is refused",
    "a.ts",
    "/* oxlint-disable-next-line no-console\n   more */\nf();",
    [{ content: "/* oxlint-disable-next-line no-console\nmore */", refusal: ONE_LINE }],
  ],
  [
    "@ts-ignore after a line comment",
    "a.ts",
    "// @ts-ignore\nf();",
    [{ content: "// @ts-ignore\nf();" }],
  ],
  [
    "@ts-expect-error after a triple slash",
    "a.ts",
    "/// @ts-expect-error\nf();",
    [{ content: "/// @ts-expect-error\nf();" }],
  ],
  [
    "@ts-ignore without a space after the slashes",
    "a.ts",
    "//@ts-ignore\nf();",
    [{ content: "//@ts-ignore\nf();" }],
  ],
  [
    "@ts-ignore inside a one-line block comment",
    "a.ts",
    "/* @ts-ignore */\nf();",
    [{ content: "/* @ts-ignore */\nf();" }],
  ],
  [
    "@ts-expect-error inside a JSDoc comment",
    "a.ts",
    "/** @ts-expect-error */\nf();",
    [{ content: "/** @ts-expect-error */\nf();" }],
  ],
  [
    "a block comment row after the directive ends the content",
    "a.ts",
    "// @ts-ignore\n/* why\n   more */\nf();",
    [{ content: "// @ts-ignore\n/* why", refusal: WHOLE }],
  ],
  [
    "a markup comment over several rows is refused",
    "a.html",
    "<!-- oxlint-disable-next-line no-debugger\n b --> <div></div>\n<p/>",
    [
      {
        content: "<!-- oxlint-disable-next-line no-debugger\nb --> <div></div>",
        refusal: ONE_LINE,
      },
    ],
  ],
  [
    "a directive behind a closed block comment is not alone",
    "a.ts",
    "/* a\n*/ // @ts-ignore\nf();",
    [{ content: "*/ // @ts-ignore\nf();", refusal: ALONE }],
  ],
  [
    "a directive on the row after a closed block comment keeps the code",
    "a.ts",
    "/* a\n*/\n// @ts-ignore\nf();",
    [{ content: "// @ts-ignore\nf();" }],
  ],
  [
    "a row that closes a block comment ends the content",
    "a.ts",
    "// @ts-ignore\n*/ /* b */\nf();",
    [{ content: "// @ts-ignore\n*/ /* b */", refusal: WHOLE }],
  ],
  [
    "a directive behind a closing row and code is not alone",
    "a.ts",
    "/* a\n*/ f(); // oxlint-disable-next-line no-debugger\ndebugger;",
    [{ content: "*/ f(); // oxlint-disable-next-line no-debugger\ndebugger;", refusal: ALONE }],
  ],
  [
    "a directive whose comment closes before code is not alone",
    "a.ts",
    "/* a\n @ts-ignore */ f();\ng();",
    [{ content: "@ts-ignore */ f();\ng();", refusal: ALONE }],
  ],
  [
    "a next-line directive behind code is not alone",
    "a.ts",
    "f(); // oxlint-disable-next-line no-debugger\ng();",
    [{ content: "f(); // oxlint-disable-next-line no-debugger\ng();", refusal: ALONE }],
  ],
  [
    "a block comment row that also holds code is the code row",
    "a.ts",
    "// @ts-ignore\n/* b */ f();\ng();",
    [{ content: "// @ts-ignore\n/* b */ f();", refusal: WHOLE }],
  ],
  [
    "@ts-ignore on line 3 of a block comment",
    "a.ts",
    "/*\n * a\n * @ts-ignore\n */\nf();",
    [{ content: "* @ts-ignore\n*/", refusal: ALONE }],
  ],
  [
    "@ts-ignore as a prefix of another word is still reported",
    "a.ts",
    "// @ts-ignoreFoo\nf();",
    [{ content: "// @ts-ignoreFoo\nf();" }],
  ],
  [
    "prettier-ignore in svelte markup has no fixed end",
    "a.svelte",
    "<!-- prettier-ignore -->\n<div></div>",
    [{ content: "<!-- prettier-ignore -->", refusal: NO_END }],
  ],
  [
    "prettier-ignore in html has no fixed end",
    "a.html",
    "<!-- prettier-ignore -->\n<div></div>",
    [{ content: "<!-- prettier-ignore -->", refusal: NO_END }],
  ],
  [
    "prettier-ignore-start in svelte has no fixed end",
    "a.svelte",
    "<!-- prettier-ignore-start -->\n<div></div>",
    [{ content: "<!-- prettier-ignore-start -->", refusal: NO_END }],
  ],
  [
    "prettier-ignore in css has no fixed end",
    "a.css",
    "/* prettier-ignore */\na {}",
    [{ content: "/* prettier-ignore */", refusal: NO_END }],
  ],
  [
    "prettier-ignore in ts has no fixed end",
    "a.ts",
    "// prettier-ignore\nf();",
    [{ content: "// prettier-ignore", refusal: NO_END }],
  ],
  [
    "svelte-ignore in markup has no fixed end",
    "a.svelte",
    "<!-- svelte-ignore a11y_x -->\n<div></div>",
    [{ content: "<!-- svelte-ignore a11y_x -->", refusal: NO_END }],
  ],
  [
    "svelte-ignore in a script comment has no fixed end",
    "a.svelte",
    "// svelte-ignore a11y_x\nf();",
    [{ content: "// svelte-ignore a11y_x", refusal: NO_END }],
  ],
  [
    "whole-file oxlint-disable covers the rest of the file",
    "a.ts",
    "/* oxlint-disable no-console */",
    [{ content: "/* oxlint-disable no-console */", refusal: LATE }],
  ],
  [
    "whole-file eslint-disable covers the rest of the file",
    "a.ts",
    "// eslint-disable\nf();",
    [{ content: "// eslint-disable", refusal: LATE }],
  ],
  [
    "@ts-nocheck covers the rest of the file",
    "a.ts",
    "// @ts-nocheck\nf();",
    [{ content: "// @ts-nocheck", refusal: LATE }],
  ],
  [
    "@TS-NOCHECK in capitals covers the rest of the file",
    "a.ts",
    "// @TS-NOCHECK\nf();",
    [{ content: "// @TS-NOCHECK", refusal: LATE }],
  ],
  [
    "@Ts-NoCheck in mixed case covers the rest of the file",
    "a.ts",
    "// @Ts-NoCheck\nf();",
    [{ content: "// @Ts-NoCheck", refusal: LATE }],
  ],
  [
    "another directive in capitals has no effect and is not reported",
    "a.ts",
    "// @TS-IGNORE\n// OXLINT-DISABLE\n// PRETTIER-IGNORE\nf();",
    [],
  ],
  [
    "next-line directive without a rule name",
    "a.ts",
    "// oxlint-disable-next-line\nf();",
    [{ content: "// oxlint-disable-next-line\nf();", refusal: RULES }],
  ],
  [
    "next-line directive naming all",
    "a.ts",
    "// oxlint-disable-next-line all\nf();",
    [{ content: "// oxlint-disable-next-line all\nf();", refusal: RULES }],
  ],
  [
    "line directive with only a reason names no rule",
    "a.ts",
    "// eslint-disable-line -- why",
    [{ content: "// eslint-disable-line -- why", refusal: RULES }],
  ],
  [
    "go nolint without a rule name",
    "a.go",
    "//nolint\nfunc f() {",
    [{ content: "//nolint\nfunc f() {", refusal: RULES }],
  ],
  [
    "go nolint naming all",
    "a.go",
    "//nolint:all\nfunc f() {",
    [{ content: "//nolint:all\nfunc f() {", refusal: RULES }],
  ],
  [
    "go nolint after code covers that line",
    "a.go",
    "f() //nolint:errcheck // why",
    [{ content: "f() //nolint:errcheck // why" }],
  ],
  [
    "go nolint before code covers the code line",
    "a.go",
    "//nolint:errcheck\nf()",
    [{ content: "//nolint:errcheck\nf()" }],
  ],
  [
    "go nolint in a line comment alone above code is approvable",
    "a.go",
    "//nolint:errcheck // why\nf()",
    [{ content: "//nolint:errcheck // why\nf()" }],
  ],
  [
    "go nolint in a block comment alone above code is approvable",
    "a.go",
    "/*nolint:errcheck */\nf()",
    [{ content: "/*nolint:errcheck */\nf()" }],
  ],
  [
    "go nolint in a block comment with code before it must stand alone",
    "a.go",
    "/*nolint:errcheck */ x := f(\na,",
    [{ content: "/*nolint:errcheck */ x := f(\na,", refusal: ALONE }],
  ],
  [
    "go nolint in a block comment that does not close on its row is refused",
    "a.go",
    "/*nolint:errcheck\nf()",
    [{ content: "/*nolint:errcheck\nf()", refusal: ONE_LINE }],
  ],
  [
    "go nolint in a block comment after code is refused",
    "a.go",
    "f() /*nolint:errcheck */ + g(",
    [{ content: "f() /*nolint:errcheck */ + g(", refusal: ALONE }],
  ],
  [
    "go nolint in a line comment after code is approvable",
    "a.go",
    "f() //nolint:errcheck",
    [{ content: "f() //nolint:errcheck" }],
  ],
  [
    "a documented directive name is not a directive",
    "a.ts",
    "/** Finds `oxlint-disable` comments. */",
    [],
  ],
  ["a directive word after other text is not a directive", "a.ts", "// see @ts-ignore", []],
  ["nolint is only read in go files", "a.ts", "const nolint = 1;", []],
  [
    "a lone CR ends the line like the linter does",
    "a.ts",
    "// oxlint-disable-next-line no-debugger\rdebugger;",
    [{ content: "// oxlint-disable-next-line no-debugger\ndebugger;" }],
  ],
  [
    "no-break space after the slashes is white space",
    "a.ts",
    "//\u00a0oxlint-disable-next-line no-debugger\nf();",
    [{ content: "//\u00a0oxlint-disable-next-line no-debugger\nf();" }],
  ],
  [
    "NEL after the slashes is white space",
    "a.ts",
    "//\u0085oxlint-disable-next-line no-debugger\nf();",
    [{ content: "//\u0085oxlint-disable-next-line no-debugger\nf();" }],
  ],
  [
    "ideographic space after the slashes is white space",
    "a.ts",
    "//\u3000oxlint-disable-next-line no-debugger\nf();",
    [{ content: "//\u3000oxlint-disable-next-line no-debugger\nf();" }],
  ],
  [
    "line separator after the block opener is white space",
    "a.ts",
    "/*\u2028oxlint-disable no-debugger */",
    [{ content: "/*\u2028oxlint-disable no-debugger */", refusal: LATE }],
  ],
  [
    "no-break space before the name of a block directive is white space",
    "a.ts",
    "/*\u00a0oxlint-disable no-debugger */",
    [{ content: "/*\u00a0oxlint-disable no-debugger */", refusal: LATE }],
  ],
  [
    "zero-width space is not white space",
    "a.ts",
    "//\u200boxlint-disable-next-line no-debugger\nf();",
    [],
  ],
  [
    "a reason after the rule list is approvable",
    "a.ts",
    "// oxlint-disable-next-line no-debugger -- why\nf();",
    [{ content: "// oxlint-disable-next-line no-debugger -- why\nf();" }],
  ],
  [
    "a reason glued to the dashes still ends the rule list",
    "a.ts",
    "// oxlint-disable-next-line no-debugger --why\nf();",
    [{ content: "// oxlint-disable-next-line no-debugger --why\nf();" }],
  ],
  [
    "a list of scoped names with a reason is approvable",
    "a.ts",
    "// oxlint-disable-next-line typescript/a, typescript/b -- why\nf();",
    [{ content: "// oxlint-disable-next-line typescript/a, typescript/b -- why\nf();" }],
  ],
  [
    "a list of a comma and a space names no rule",
    "a.ts",
    "// oxlint-disable-next-line , \nf();",
    [{ content: "// oxlint-disable-next-line ,\nf();", refusal: RULES }],
  ],
  [
    "a list of a period names no rule",
    "a.ts",
    "// oxlint-disable-next-line .\nf();",
    [{ content: "// oxlint-disable-next-line .\nf();", refusal: RULES }],
  ],
  [
    "a list of a word with punctuation names no rule",
    "a.ts",
    "// oxlint-disable-next-line because!\nf();",
    [{ content: "// oxlint-disable-next-line because!\nf();", refusal: RULES }],
  ],
  [
    "a go nolint with only a dash names no rule",
    "a.go",
    "//nolint:--why\nfunc f() {",
    [{ content: "//nolint:--why\nfunc f() {", refusal: RULES }],
  ],
  [
    "a go nolint with a list of a period names no rule",
    "a.go",
    "//nolint:.\nfunc f() {",
    [{ content: "//nolint:.\nfunc f() {", refusal: RULES }],
  ],
  [
    "a go nolint list of two rules is approvable",
    "a.go",
    "//nolint:errcheck,gosec // why\nf()",
    [{ content: "//nolint:errcheck,gosec // why\nf()" }],
  ],
  [
    "a glob in a string does not open a comment",
    "a.ts",
    'const g = "src/**";\n// oxlint-disable-next-line no-debugger -- why\nf();\ng();',
    [{ content: "// oxlint-disable-next-line no-debugger -- why\nf();" }],
  ],
  [
    "a single-quoted glob does not open a comment",
    "a.ts",
    "const g = 'a/*';\n// oxlint-disable-next-line no-debugger -- why\nf();\ng();",
    [{ content: "// oxlint-disable-next-line no-debugger -- why\nf();" }],
  ],
  [
    "an escaped quote keeps the string open over a comment opener",
    "a.ts",
    'const g = "\\"/*";\n// oxlint-disable-next-line no-debugger -- why\nf();\ng();',
    [{ content: "// oxlint-disable-next-line no-debugger -- why\nf();" }],
  ],
  [
    "a directive on a later row of a block comment is refused",
    "a.ts",
    'const s = "a//b"; /* open\noxlint-disable-next-line no-debugger -- why\n*/ f();\ng();',
    [{ content: "oxlint-disable-next-line no-debugger -- why\n*/ f();", refusal: ONE_LINE }],
  ],
  [
    "the row after the directive ends the content whatever quotes it holds",
    "a.ts",
    "// @ts-ignore\nreturn' ' /*'\nz */ f();",
    [{ content: "// @ts-ignore\nreturn' ' /*'", refusal: WHOLE }],
  ],
  [
    "quotes on the row before the directive do not change the content",
    "a.ts",
    "return' ' /*'\n// @ts-ignore\nk;\n*/ b();\nc();",
    [{ content: "// @ts-ignore\nk;" }],
  ],
  [
    "a regex with a class of quotes does not change the content",
    "a.ts",
    "// @ts-ignore\nx = /[\"']/; /* c\n */ f();\ng();",
    [{ content: "// @ts-ignore\nx = /[\"']/; /* c", refusal: WHOLE }],
  ],
  [
    "a markup directive whose comment closes on a later row is refused",
    "a.html",
    '<!-- oxlint-disable-next-line no-debugger -- why\n<p>" <!-- a "\n-->\n<div></div>',
    [
      {
        content: '<!-- oxlint-disable-next-line no-debugger -- why\n<p>" <!-- a "',
        refusal: ONE_LINE,
      },
    ],
  ],
  [
    "blank and line comment rows are passed up to a block comment row",
    "a.ts",
    "// @ts-ignore\n\n// more\n/* x */\nf();",
    [{ content: "// @ts-ignore\n// more\n/* x */", refusal: WHOLE }],
  ],
  [
    "a directive with no fixed end keeps its row only",
    "a.ts",
    "/* oxlint-disable no-console\n*/\nf();",
    [{ content: "/* oxlint-disable no-console", refusal: LATE }],
  ],
  [
    "a markup comment on one row is approvable",
    "a.html",
    "<!-- oxlint-disable-next-line no-debugger -->\nf();",
    [{ content: "<!-- oxlint-disable-next-line no-debugger -->\nf();" }],
  ],
  [
    "slashes on a later row of a block comment read as a line comment",
    "a.ts",
    "f(); /*\n// oxlint-disable-line a */",
    [{ content: "// oxlint-disable-line a */", refusal: WHOLE }],
  ],
  [
    "a row that closes a block comment opened before the directive is the code row",
    "a.ts",
    "don't /* x' // oxlint-disable-next-line no-debugger -- why\n*/ f();\ng();",
    [
      {
        content: "don't /* x' // oxlint-disable-next-line no-debugger -- why\n*/ f();",
        refusal: ALONE,
      },
    ],
  ],
];

for (const tool of ["oxlint", "eslint"]) {
  for (const line of ["next-line", "line"]) {
    for (const form of ["--why", "---", "- why", "-- why"]) {
      test(`${tool}-disable-${line} with "${form}" names no rule`, () => {
        const source =
          line === "line"
            ? `f(); // ${tool}-disable-line ${form}`
            : `// ${tool}-disable-next-line ${form}\nf();`;
        expect(directiveFindings("a.ts", source).map((finding) => finding.refusal)).toEqual([
          RULES,
        ]);
      });
    }
  }
}

for (const [name, file, source, expected] of cases) {
  test(name, () => {
    expect(directiveFindings(file, source).map(shape)).toEqual([...expected]);
  });
}

const severalRows: readonly (readonly [string, (tool: string) => string])[] = [
  ["closes on a later row", (tool) => `f(); /* ${tool}-disable-line a,\n b */`],
  ["opens on an earlier row", (tool) => `f(); /*\n ${tool}-disable-line a */`],
  ["opens on an earlier row at a star", (tool) => `f(); /*\n * ${tool}-disable-line a */`],
];

for (const tool of ["oxlint", "eslint"]) {
  for (const file of ["a.ts", "a.svelte"]) {
    for (const [shapeName, source] of severalRows) {
      test(`${tool}-disable-line in ${file} is refused when its comment ${shapeName}`, () => {
        const text = file === "a.svelte" ? `<script>\n${source(tool)}\n</script>` : source(tool);
        expect(directiveFindings(file, text).map((finding) => finding.refusal)).toEqual([ONE_LINE]);
      });
    }
    test(`${tool}-disable-line in ${file} is approvable in a comment on one line`, () => {
      expect(directiveFindings(file, `f(); /* ${tool}-disable-line a */`).map(shape)).toEqual([
        { content: `f(); /* ${tool}-disable-line a */` },
      ]);
    });
  }
}

test.each([
  ["U+2028", "\u2028", "@ts-ignore"],
  ["U+2029", "\u2029", "@ts-expect-error"],
])("a directive after %s, a line end of the type check, is found", (_point, end, name) => {
  const source = `a();\n/* a${end} ${name} */\nf();\ng();`;
  expect(directiveFindings("a.ts", source)).toEqual([
    { file: "a.ts", line: 2, content: `/* a${end} ${name} */\nf();` },
  ]);
});

test.each(["a.htm", "a.scss", "a.less"])("prettier-ignore in %s is reported", (file) => {
  const comment = file.endsWith(".htm") ? "<!-- prettier-ignore -->" : "// prettier-ignore";
  expect(directiveFindings(file, `${comment}\nx`).map(shape)).toEqual([
    { content: comment, refusal: NO_END },
  ]);
});

test.each([
  ["on the directive row", "f(/[//]/); /* oxlint-disable-next-line a,\n b,\n c */\ng();"],
  [
    "on the row that opens the comment",
    "f(/[//]/); /*\n oxlint-disable-next-line a,\n b,\n c */\ng();",
  ],
  [
    "that closes another before opening its own",
    "f(/[//]/); /* a\n*//* oxlint-disable-next-line no-empty,\n no-console,\n no-debugger */\ng();",
  ],
])("a next-line comment over rows after a regex with slashes %s is refused", (_name, source) => {
  expect(directiveFindings("a.ts", source).map((found) => found.refusal)).toEqual([ONE_LINE]);
});

test.each(["/* a */ // ", "// "])(
  "%sstarts a line comment, so a directive after it ends on its row",
  (opener) => {
    for (const name of ["oxlint-disable-next-line a", "oxlint-disable-line a"]) {
      const next = name.includes("next-line");
      const row = next ? `${opener}${name}` : `f(); ${opener}${name}`;
      const content = next ? `${row}\nf();` : row;
      const refusal = next ? ALONE : WHOLE;
      expect(directiveFindings("a.ts", `${row}\nf();\ng();`).map(shape)).toEqual([
        opener.includes("/*") ? { content, refusal } : { content },
      ]);
    }
  },
);

test.each(["//* ", "/**/ // "])("%sholds a block opener, so it must close on its row", (opener) => {
  const source = `${opener}oxlint-disable-line a\nf();`;
  expect(directiveFindings("a.ts", source).map((found) => found.refusal)).toEqual([ONE_LINE]);
});

test.each(["/* z *//* ", "f(/[//]/); /* z *//* "])(
  "%sopens a block comment right after another closes",
  (opener) => {
    for (const name of ["oxlint-disable-line", "oxlint-disable-next-line"]) {
      const several = `${opener}${name} a,\n b */\ng();`;
      expect(directiveFindings("a.ts", several).map((found) => found.refusal)).toEqual([ONE_LINE]);
    }

    const single = `${opener}oxlint-disable-line a */`;
    expect(directiveFindings("a.ts", single).map(shape)).toEqual([
      { content: single, refusal: WHOLE },
    ]);
  },
);

test("a block comment row that also holds code is the covered row", () => {
  const source = "// oxlint-disable-next-line no-debugger\n/* x */ debugger;\ng();";
  expect(directiveFindings("a.ts", source).map(shape)).toEqual([
    { content: "// oxlint-disable-next-line no-debugger\n/* x */ debugger;", refusal: WHOLE },
  ]);
});

const BESIDE: readonly (readonly [string, string])[] = [
  ["a.ts", "/* oxlint-disable-next-line a */ const b = raw as {\n  k: string;"],
  ["a.ts", "/* eslint-disable-next-line a */ const b = raw as {\n  k: string;"],
  ["a.ts", "/* oxlint-disable-next-line a */ f();\ng();"],
  ["a.ts", "/* eslint-disable-next-line a */ f();\ng();"],
  ["a.ts", "f(); // oxlint-disable-next-line a\ng();"],
  ["a.ts", "f(); // @ts-ignore\ng();"],
  ["a.ts", "f(); // @ts-expect-error\ng();"],
  ["a.ts", "/* @ts-ignore */ f();\ng();"],
  ["a.ts", "/*\n * @ts-ignore */\ng();"],
  ["a.ts", "/* @ts-ignore */ /* b */\ng();"],
  ["a.ts", "/* a */ /* oxlint-disable-next-line a */\ng();"],
  ["a.ts", "// a\u2028/* oxlint-disable-next-line a */ f();\ng();"],
  ["a.svelte", "{/* @ts-ignore */}\ng();"],
  ["a.svelte", "<!-- oxlint-disable-next-line a --> <p>\ng();"],
  ["a.html", "<!--> <!-- oxlint-disable-next-line a -->\ng();"],
];

test.each(BESIDE)("in %s a comment beside other text cannot be approved: %j", (file, source) => {
  expect(directiveFindings(file, source).map((found) => found.refusal)).toEqual([ALONE]);
});

test.each([
  "// oxlint-disable-next-line a",
  "/* eslint-disable-next-line a */",
  "<!-- oxlint-disable-next-line a -->",
  "// @ts-ignore",
  "/* @ts-ignore */",
  "<!-- @ts-expect-error -->",
])("a directive alone on its line above a whole line can be approved: %s", (comment) => {
  expect(directiveFindings("a.ts", `  ${comment}  \n  f();`).map(shape)).toEqual([
    { content: `${comment}\nf();` },
  ]);
});

test("the reported line is the 1-based line of the directive", () => {
  const [finding] = directiveFindings("a.ts", "a();\n// @ts-ignore\nf();");
  expect(finding?.line).toBe(2);
});

test("the repository holds exactly the approved suppressions", () => {
  const project = openProject(ROOT);
  const findings = project.production.flatMap((file) =>
    directiveFindings(file, project.read(file)),
  );
  expect(findings.filter((finding) => finding.refusal !== undefined)).toEqual([]);
  expect(findings.map((finding) => finding.file).toSorted()).toEqual(
    [
      "apps/web/src/lib/server/composition/request.ts",
      "packages/contracts/src/kernel/ids.ts",
      "packages/contracts/src/system/event-bus.ts",
      "packages/di/src/binding-map.ts",
      "packages/durable-docs/src/decode/decode.ts",
      "packages/logging/src/file-logger.ts",
      "packages/store/src/commit-listeners.ts",
      "packages/store/src/projectors.ts",
      "packages/store/src/transaction.ts",
      "packages/telemetry/src/client.ts",
    ].toSorted(),
  );
});

test.each([
  ["a.js", "--> oxlint-disable no-console", "--> oxlint-disable no-console", LATE],
  ["a.js", "--> oxlint-disable-line no-console", "--> oxlint-disable-line no-console", ALONE],
  [
    "a.js",
    "f(); /* a */ --> eslint-disable-line no-console",
    "f(); /* a */ --> eslint-disable-line no-console",
    ALONE,
  ],
  [
    "a.js",
    "--> oxlint-disable-next-line no-console\nf();",
    "--> oxlint-disable-next-line no-console\nf();",
    ALONE,
  ],
  ["a.js", "  --> @ts-ignore\nf();", "--> @ts-ignore\nf();", ALONE],
  ["a.js", "--> oxlint-disable-next-line\nf();", "--> oxlint-disable-next-line\nf();", RULES],
  ["a.go", "--> nolint:errcheck", "--> nolint:errcheck", ALONE],
  ["a.go", "f() --> nolint:errcheck", "f() --> nolint:errcheck", ALONE],
])("in %s a directive after --> is refused: %j", (file, source, content, refusal) => {
  expect(directiveFindings(file, source)).toMatchObject([{ content, refusal }]);
});

test("--> in ordinary code is no directive", () => {
  expect(directiveFindings("a.js", "while (i --> 0) f(i);\n--> done\n")).toEqual([]);
});
