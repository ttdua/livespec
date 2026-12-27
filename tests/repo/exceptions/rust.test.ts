import { afterAll, expect, test } from "bun:test";
import { cleanupTemp } from "../../../packages/repo-git/tests/support/temp.ts";
import { openProject } from "../../../scripts/lint/exceptions/project.ts";
import { rustFindings, testFileOf } from "../../../scripts/lint/exceptions/rust.ts";
import { ROOT } from "../helpers.ts";
import { temporaryProject } from "./support.ts";

afterAll(() => {
  cleanupTemp();
});

const EXPECTED = "#[expect(dead_code)]\nfn f() {}\n";
const EXPECTED_ITEM = "#[expect(dead_code)]\nfn f() {}";

async function findingsOf(files: Readonly<Record<string, string>>) {
  const root = await temporaryProject(files);
  return rustFindings(openProject(root));
}

test("skips test code and reports binaries and build scripts", async () => {
  const findings = await findingsOf({
    "crates/a/src/main.rs": "#[cfg(test)]\nmod helpers;",
    "crates/a/src/helpers.rs": EXPECTED,
    "crates/a/src/helpers/deep.rs": EXPECTED,
    "crates/a/tests/t.rs": EXPECTED,
    "crates/a/tests/common/mod.rs": EXPECTED,
    "crates/a/src/bin/tool.rs": EXPECTED,
    "crates/a/build.rs": EXPECTED,
  });
  expect(findings).toEqual([
    {
      file: "crates/a/build.rs",
      line: 1,
      content: EXPECTED_ITEM,
    },
    {
      file: "crates/a/src/bin/tool.rs",
      line: 1,
      content: EXPECTED_ITEM,
    },
  ]);
});

test("finds the test module of a file beside its folder", async () => {
  const findings = await findingsOf({
    "crates/a/src/foo.rs": "#[cfg(test)]\nmod x;",
    "crates/a/src/foo/x.rs": EXPECTED,
    "crates/a/src/foo/y.rs": EXPECTED,
  });
  expect(findings).toEqual([{ file: "crates/a/src/foo/y.rs", line: 1, content: EXPECTED_ITEM }]);
});

test("a file of a test module declared again in its parent is production", async () => {
  const findings = await findingsOf({
    "crates/a/src/lib.rs": "#[cfg(test)]\nmod x;\nmod x;",
    "crates/a/src/x.rs": EXPECTED,
  });
  expect(findings).toEqual([{ file: "crates/a/src/x.rs", line: 1, content: EXPECTED_ITEM }]);
});

test("a file of a test module declared by a production module in another file is production", async () => {
  const findings = await findingsOf({
    "crates/a/src/lib.rs": "#[cfg(test)]\nmod x;",
    "crates/a/src/main.rs": "mod x;",
    "crates/a/src/x.rs": EXPECTED,
  });
  expect(findings).toEqual([{ file: "crates/a/src/x.rs", line: 1, content: EXPECTED_ITEM }]);
});

test("a file named by a path attribute is production", async () => {
  const findings = await findingsOf({
    "crates/a/src/lib.rs": "#[cfg(test)]\nmod x;",
    "crates/a/src/foo.rs": '#[path = "x.rs"]\nmod y;',
    "crates/a/src/x.rs": EXPECTED,
  });
  expect(findings).toEqual([{ file: "crates/a/src/x.rs", line: 1, content: EXPECTED_ITEM }]);
});

test("a test module of a production module stays test code", async () => {
  const findings = await findingsOf({
    "crates/a/src/lib.rs": "mod x;",
    "crates/a/src/x.rs": "#[cfg(test)]\nmod tests;",
    "crates/a/src/x/tests.rs": EXPECTED,
  });
  expect(findings).toEqual([]);
});

test("a file named by a path inside a block is production", async () => {
  const findings = await findingsOf({
    "crates/a/src/lib.rs": "#[cfg(test)]\nmod x;",
    "crates/a/src/foo.rs": 'mod a { #[path = "x.rs"] mod y; }',
    "crates/a/src/x.rs": EXPECTED,
  });
  expect(findings).toEqual([{ file: "crates/a/src/x.rs", line: 1, content: EXPECTED_ITEM }]);
});

test("every Rust file outside test code is checked, not only crate sources", async () => {
  const findings = await findingsOf({ "scripts/gen.rs": EXPECTED });
  expect(findings).toEqual([{ file: "scripts/gen.rs", line: 1, content: EXPECTED_ITEM }]);
});

test("a refused allow is reported with its refusal", async () => {
  const findings = await findingsOf({ "crates/a/src/lib.rs": "#[allow(dead_code)]\nfn f() {}" });
  expect(findings).toEqual([
    {
      file: "crates/a/src/lib.rs",
      line: 1,
      content: "#[allow(dead_code)]\nfn f() {}",
      refusal: "use `#[expect]`",
    },
  ]);
});

test("a nested plain module makes its name production in any folder", async () => {
  const findings = await findingsOf({
    "crates/a/src/lib.rs": "mod a {\n    mod x;\n}\n",
    "crates/a/src/a.rs": "#[cfg(test)]\nmod x;\n",
    "crates/a/src/a/x.rs": EXPECTED,
  });
  expect(findings).toEqual([{ file: "crates/a/src/a/x.rs", line: 1, content: EXPECTED_ITEM }]);
});

test("a production path to a file under a test folder makes that file production", async () => {
  const findings = await findingsOf({
    "crates/a/src/lib.rs": "#[cfg(test)]\nmod x;\n",
    "crates/a/src/foo.rs": '#[path = "x/y.rs"]\nmod y;\n',
    "crates/a/src/x/y.rs": EXPECTED,
    "crates/a/src/x/z.rs": EXPECTED,
  });
  expect(findings).toEqual([{ file: "crates/a/src/x/y.rs", line: 1, content: EXPECTED_ITEM }]);
});

test("a production module below a test folder stays production", async () => {
  const findings = await findingsOf({
    "crates/a/src/lib.rs": '#[cfg(test)]\nmod x;\n#[path = "x/p.rs"]\nmod p;\n',
    "crates/a/src/x/p.rs": "mod y;\n",
    "crates/a/src/x/p/y.rs": EXPECTED,
    "crates/a/src/x/y.rs": EXPECTED,
  });
  expect(findings).toEqual([
    { file: "crates/a/src/x/p/y.rs", line: 1, content: EXPECTED_ITEM },
    { file: "crates/a/src/x/y.rs", line: 1, content: EXPECTED_ITEM },
  ]);
});

const TEST_FILE_MODULE = {
  "crates/a/src/x.rs": "#[cfg(test)]\nmod tests;\n",
  "crates/a/src/x/tests.rs": "mod deep;\n",
  "crates/a/src/x/tests/deep.rs": EXPECTED,
};

test("a module declared in a test file is test code", async () => {
  const findings = await findingsOf({ "crates/a/src/lib.rs": "mod x;\n", ...TEST_FILE_MODULE });
  expect(findings).toEqual([]);
});

test("a test file's module stays production when production also declares it", async () => {
  const findings = await findingsOf({
    "crates/a/src/lib.rs": 'mod x;\n#[path = "x/tests/deep.rs"]\nmod d;\n',
    ...TEST_FILE_MODULE,
  });
  expect(findings).toEqual([
    { file: "crates/a/src/x/tests/deep.rs", line: 1, content: EXPECTED_ITEM },
  ]);
});

test("the answer does not depend on the order of the files", () => {
  const files = Object.entries({ "crates/a/src/lib.rs": "mod x;\n", ...TEST_FILE_MODULE }).map(
    ([path, source]) => ({ path, source }),
  );
  const deep = "crates/a/src/x/tests/deep.rs";
  expect([testFileOf(files)(deep), testFileOf(files.toReversed())(deep)]).toEqual([true, true]);
});

test.each([
  [
    "a child of a file loaded through a path lies in that file's folder",
    {
      "crates/a/src/lib.rs": '#[cfg(test)]\nmod x;\n#[path = "x/p.rs"]\nmod p;\n',
      "crates/a/src/x/p.rs": "pub mod y;\n",
      "crates/a/src/x/y.rs": EXPECTED,
    },
    "crates/a/src/x/y.rs",
  ],
  [
    "a child of a file loaded through a nested path lies in that file's folder",
    {
      "crates/a/src/lib.rs": '#[cfg(test)]\nmod x;\nmod a { #[path = "../x/p.rs"] mod p; }\n',
      "crates/a/src/x/p.rs": "pub mod y;\n",
      "crates/a/src/x/y.rs": EXPECTED,
    },
    "crates/a/src/x/y.rs",
  ],
  [
    "a nested name is production below a test module of another name",
    {
      "crates/a/src/lib.rs":
        "#[cfg(test)]\nmod x;\n#[cfg(not(test))]\nmod x {\n    pub mod y;\n}\n",
      "crates/a/src/x/y.rs": EXPECTED,
    },
    "crates/a/src/x/y.rs",
  ],
  [
    "a nested name is production for the files below its folder",
    {
      "crates/a/src/lib.rs": "#[cfg(test)]\nmod x;\nmod x {\n    pub mod y;\n}\n",
      "crates/a/src/x/y/z.rs": EXPECTED,
    },
    "crates/a/src/x/y/z.rs",
  ],
])("%s, in any file order", (_name, sources, production) => {
  const files = Object.entries(sources).map(([path, source]) => ({ path, source }));
  expect([testFileOf(files)(production), testFileOf(files.toReversed())(production)]).toEqual([
    false,
    false,
  ]);
});

const UNREAD = "the checker does not read that code";

test.each([
  ['include!("x.inc");', 'include!("x.inc");'],
  ['std::include! ("y.rs");', 'std::include! ("y.rs");'],
  ['fn f() {\n    ::core::include!{"x.inc"}\n}', '::core::include!{"x.inc"}'],
  [
    'macro_rules! m { () => { include!("x.inc"); } }',
    'macro_rules! m { () => { include!("x.inc"); } }',
  ],
  ['#[path = "x.inc"]\nmod x;', '#[path = "x.inc"]'],
  ['#[path = "absent.rs"]\nmod x;', '#[path = "absent.rs"]'],
  ['#[path = "../tests/t.rs"]\nmod x;', '#[path = "../tests/t.rs"]'],
  ['#[path = "/y.rs"]\nmod x;', '#[path = "/y.rs"]'],
  ['#[path = r"y.rs"]\nmod x;', '#[path = r"y.rs"]'],
  ['#[path = "\\x79.rs"]\nmod x;', '#[path = "\\x79.rs"]'],
  ['#[path = "sub"]\nmod a {\n    mod b;\n}', '#[path = "sub"]'],
  ['#[cfg_attr(unix, path = "x.inc")]\nmod x;', '#[cfg_attr(unix, path = "x.inc")]'],
  [
    '#[cfg_attr(unix, path = "y.rs", path = "x.inc")]\nmod x;',
    '#[cfg_attr(unix, path = "y.rs", path = "x.inc")]',
  ],
  ['mod a {\n    #[path = "x.inc"]\n    mod x;\n}', '#[path = "x.inc"]'],
  ['mod a {\n    #[path = "t.rs"]\n    mod x;\n}', '#[path = "t.rs"]'],
  ['mod a {\n    #[path = "both.rs"]\n    mod x;\n}', '#[path = "both.rs"]'],
])("refuses code from another file: %j", async (source, content) => {
  const findings = await findingsOf({
    "crates/a/src/lib.rs": source,
    "crates/a/src/y.rs": "",
    "crates/a/src/x.inc": "",
    "crates/a/src/both.rs": "",
    "crates/a/tests/both.rs": "",
    "crates/a/tests/t.rs": "",
  });
  const line = source.slice(0, source.indexOf(content)).split("\n").length;
  expect(findings).toMatchObject([{ file: "crates/a/src/lib.rs", line, content, refusal: UNREAD }]);
});

test.each([
  '#[path = "y.rs"]\nmod x;',
  '#[cfg_attr(unix, path = "y.rs")]\nmod x;',
  'mod a {\n    #[path = "../y.rs"]\n    mod x;\n}',
  '#[cfg(test)]\n#[path = "x.inc"]\nmod x;',
  '#[cfg(test)]\nmod t {\n    include!("x.inc");\n}',
  'const A: &str = include_str!("x.inc");\nconst B: &[u8] = include_bytes!("x.inc");',
  '// include!("x.inc");\nconst A: &str = "#[path = \\"x.inc\\"]";',
  "fn f(include: u8) -> bool { include != 0 }",
  '#[serde(rename = "a", path = "x.inc")]\nstruct A;',
])("accepts %j", async (source) => {
  const findings = await findingsOf({
    "crates/a/src/lib.rs": source,
    "crates/a/src/y.rs": "",
  });
  expect(findings).toEqual([]);
});

test("the repository has no lint attribute in production Rust", () => {
  expect(rustFindings(openProject(ROOT))).toEqual([]);
});
