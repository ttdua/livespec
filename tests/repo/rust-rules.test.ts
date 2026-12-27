import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import * as v from "valibot";
import { lintAttributes, productionModules, testModules } from "../../scripts/lint/rust-attributes";
import { ROOT } from "./helpers";

const temporaries: string[] = [];

afterAll(async () => {
  await Promise.all(temporaries.map((dir) => rm(dir, { recursive: true, force: true })));
});

async function temporary(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "rust-rules-"));
  temporaries.push(dir);
  return dir;
}

async function writeFiles(root: string, files: Readonly<Record<string, string>>): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await Bun.write(join(root, path), text);
  }
}

async function run(command: string[], cwd: string, env: Record<string, string> = {}) {
  const proc = Bun.spawn(command, {
    cwd,
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, code };
}

describe("lintAttributes", () => {
  const found = (line: number, text: string) => [{ line, text }];
  const DEAD = "#[allow(dead_code)]";
  const cases: readonly (readonly [string, string, ReturnType<typeof found>])[] = [
    ["an outer allow", `#[allow(dead_code)]\nfn a() {}`, found(1, DEAD)],
    ["an inner allow", `#![allow(dead_code)]`, found(1, "#![allow(dead_code)]")],
    ["an expect", `#[expect(dead_code)]\nfn a() {}`, found(1, "#[expect(dead_code)]")],
    [
      "an allow through cfg_attr",
      `#[cfg_attr(unix, allow(dead_code))]\nfn a() {}`,
      found(1, "#[cfg_attr(unix, allow(dead_code))]"),
    ],
    [
      "an allow through cfg_attr(test)",
      `#[cfg_attr(test, allow(dead_code))]\nfn a() {}`,
      found(1, "#[cfg_attr(test, allow(dead_code))]"),
    ],
    [
      "an attribute over several lines",
      `fn a() {}\n#[allow(\n    dead_code,\n    reason = "x"\n)]\nfn b() {}`,
      found(2, `#[allow( dead_code, reason = "x" )]`),
    ],
    [
      "an attribute after a lifetime and a char literal",
      `fn a<'a>(x: &'a str) -> char { '"' }\n#[allow(dead_code)]\nfn b() { let _ = "x"; }`,
      found(2, DEAD),
    ],
    [
      "an attribute after a raw string",
      `const A: &str = r"\\";\n#[allow(dead_code)]\nfn b() { let _ = "x"; }`,
      found(2, DEAD),
    ],
    ["text in a raw string", `const A: &str = r#"" #[allow(dead_code)]"#;`, []],
    ["text in a line comment", `// #[allow(dead_code)]`, []],
    ["text in a nested block comment", `/* /* */ #[allow(dead_code)] */`, []],
    ["text in a string", `const A: &str = "\\" #[allow(dead_code)]";`, []],
    [
      "an attribute after a test module",
      `#[cfg(test)]\nmod tests {\n    #[allow(dead_code)]\n    fn a() {}\n}\n#[allow(dead_code)]\nfn b() {}`,
      found(6, DEAD),
    ],
    [
      "further attributes on a test item",
      `#[cfg(test)]\n#[allow(dead_code)]\nfn a() { let _ = "}"; }\n#[allow(dead_code)]\nfn b() {}`,
      found(4, DEAD),
    ],
    [
      "a cfg that only includes test",
      `#[cfg(all(test, unix))]\nmod a { #[allow(dead_code)] fn b() {} }`,
      found(2, DEAD),
    ],
    ["an attribute before cfg(test)", `#[allow(dead_code)]\n#[cfg(test)]\nfn a() {}`, []],
    [
      "a field after a test field",
      `struct A {\n    #[cfg(test)]\n    a: u8,\n    #[allow(dead_code)]\n    b: u8,\n}`,
      found(4, DEAD),
    ],
    [
      "a field after a test field named like a keyword",
      `struct A {\n    #[cfg(test)]\n    union: u8,\n    #[allow(dead_code)]\n    b: u8,\n}`,
      found(4, DEAD),
    ],
    [
      "an arm after a test arm named union",
      `fn f(v: u8) {\n    match v {\n        #[cfg(test)]\n        union => 1,\n        #[allow(dead_code)]\n        _ => 2,\n    };\n}`,
      found(5, DEAD),
    ],
    [
      "a guarded test arm named union",
      `fn f(v: u8) {\n    match v {\n        #[cfg(test)]\n        union if true => 1,\n        #[allow(dead_code)]\n        _ => 2,\n    };\n}`,
      found(5, DEAD),
    ],
    [
      "a shorthand after a test shorthand named union",
      `fn f() -> A {\n    A {\n        #[cfg(test)]\n        union,\n        #[allow(dead_code)]\n        b,\n    }\n}`,
      found(5, DEAD),
    ],
    [
      "a shorthand after a test shorthand named macro_rules",
      `fn f() -> A {\n    A {\n        #[cfg(test)]\n        macro_rules,\n        #[allow(dead_code)]\n        b,\n    }\n}`,
      found(5, DEAD),
    ],
    [
      "an attribute in a test union and a test macro",
      `#[cfg(test)]\nunion U<T> { #[allow(dead_code)] a: T, b: u8 }\n#[cfg(test)]\nmacro_rules! m { () => { #[allow(dead_code)] fn a() {} }; }`,
      [],
    ],
    [
      "commas and semicolons in a test function",
      `#[cfg(test)]\nfn a<A, B>(x: [u8; 4]) { #[allow(dead_code)] fn b() {} }`,
      [],
    ],
    [
      "a raw identifier",
      `fn a() { let r#type = 1; }\n#[allow(dead_code)]\nfn b() {}`,
      found(2, DEAD),
    ],
    ["other attributes", `#[derive(Debug)]\n#[doc = "allow(x)"]\nstruct A;`, []],
  ];

  test.each(cases)("reads %s", (_name, source, expected) => {
    expect(lintAttributes(source)).toMatchObject(expected);
  });
});

describe("lintAttributes items and refusals", () => {
  const cases: readonly (readonly [string, string, { item: string; refusal?: string }])[] = [
    [
      "an expect over a function",
      `#[expect(dead_code)]\nfn a() {\n    b();\n}`,
      { item: "#[expect(dead_code)]\nfn a() {\n    b();\n}" },
    ],
    [
      "an expect with a second attribute",
      `#[expect(dead_code)]\n#[inline]\nfn a() {}`,
      { item: "#[expect(dead_code)]\n#[inline]\nfn a() {}" },
    ],
    [
      "an expect through cfg_attr over a struct",
      `#[cfg_attr(unix, expect(dead_code))]\nstruct A;`,
      { item: "#[cfg_attr(unix, expect(dead_code))]\nstruct A;" },
    ],
    ["rustfmt skip", `#[rustfmt::skip]\nfn a() {}`, { item: "#[rustfmt::skip]\nfn a() {}" }],
    [
      "an allow",
      `#[allow(dead_code)]\nfn a() {}`,
      { item: "#[allow(dead_code)]\nfn a() {}", refusal: "use `#[expect]`" },
    ],
    [
      "an inner expect",
      `#![expect(dead_code)]`,
      { item: "#![expect(dead_code)]", refusal: "it covers a whole module" },
    ],
    [
      "an inner rustfmt skip",
      `#![rustfmt::skip]`,
      { item: "#![rustfmt::skip]", refusal: "it covers a whole module" },
    ],
  ];

  test.each(cases)("reports %s", (_name, source, expected) => {
    const [found] = lintAttributes(source);
    expect(found).toMatchObject(expected);
    if (expected.refusal === undefined) expect(found?.refusal).toBeUndefined();
  });
});

test("productionModules reads production modules and their path values", () => {
  const source = `#[cfg(not(test))]\nmod x;\n#[cfg(test)]\nmod x;\n#[path = "p.rs"]\nmod y;\n#[cfg(test)]\nmod z;\nmod a { #[path = "q.rs"] mod b; }`;
  expect(productionModules(source)).toEqual({
    names: [{ value: "x", nested: false }],
    paths: [
      { value: "p.rs", nested: false },
      { value: "q.rs", nested: true },
    ],
  });
});

test("productionModules keeps a plain module declared inside a block by name", () => {
  expect(productionModules("mod a { mod x; }").names).toEqual([{ value: "x", nested: true }]);
});

test.each([
  ["a lifetime named like a keyword", `fn a() -> &'static str { "}" }`],
  ["a return type", "fn a() -> u8 { 1 }"],
  ["a const block in an array length", "fn a() -> [u8; { 1 }] { g() }"],
])("a fn with %s ends at its body", (_name, item) => {
  const source = `#[expect(x)]\n${item}\nfn z(){}`;
  expect(lintAttributes(source)[0]?.item).toBe(`#[expect(x)]\n${item}`);
});

test.each([
  ["a braced struct with a const default", "struct A<const N: usize = { 1 }> { f: u8 }"],
  [
    "a braced struct with a const block in its where clause",
    "struct A where A<{ 1 }>: Tr { f: u8 }",
  ],
  [
    "a tuple struct with a comparison in a const default",
    "struct A<const B: bool = { 2 > 1 }>(u8);",
  ],
  ["a macro_rules in parentheses", "macro_rules! m (() => { a }; (x) => { b });"],
  ["a macro_rules in brackets", "macro_rules! m [() => { a }; (x) => { b }];"],
  ["a macro_rules in braces", "macro_rules! m { () => { a }; (x) => { b } }"],
  ["a comparison in an array length", "fn f() -> [u8; (2 > 1) as usize + { 0 }] { body }"],
  ["a match arm in a const block of its header", "fn f() -> A<{ match 1 { _ => 2 } }> { body }"],
  ["a fat arrow among its generics", "fn f() -> A<m!(_ => 1), { 2 }> { body }"],
  ["a variable named union", "union = S { a: 1 }.get(2);"],
])("the item of %s ends at its own end", (_name, item) => {
  const source = `#[expect(x)]\n${item}\nfn z(){}`;
  expect(lintAttributes(source)[0]?.item).toBe(`#[expect(x)]\n${item}`);
});

describe("lintAttributes covers the whole item", () => {
  // [name, source, edited token (in the item), its replacement]
  const shapes: readonly (readonly [string, string, string, string])[] = [
    [
      "a let with an if",
      `fn f(b: bool) {\n    #[expect(x)]\n    let a = if b { 1 } else { 2 };\n}`,
      "{ 2 }",
      "{ 3 }",
    ],
    [
      "a const with a struct literal call",
      `#[expect(x)]\nconst A: u8 = S { a: 1 }.get(2);`,
      "get(2)",
      "get(3)",
    ],
    ["a const with a block sum", `#[expect(x)]\nconst A: u8 = { 1 } + 2;`, "+ 2", "+ 3"],
    ["a const with an array type", `#[expect(x)]\nconst A: [u8; 2] = [1, 2];`, "[1, 2]", "[1, 3]"],
    [
      "a match arm with a struct pattern",
      `fn f(v: u8) -> u8 {\n    match v {\n        #[expect(x)]\n        A { b } => c(1),\n        _ => 0,\n    }\n}`,
      "c(1)",
      "c(2)",
    ],
    [
      "a tuple struct with a const default",
      `#[expect(x)]\nstruct A<const N: usize = { 1 }>(u8);`,
      "(u8)",
      "(u16)",
    ],
    [
      "a statement starting with unsafe",
      `fn f() -> u8 {\n    #[expect(x)]\n    unsafe { a() }.b(3)\n}`,
      "b(3)",
      "b(4)",
    ],
    [
      "a let with a generic type",
      `fn f() {\n    #[expect(x)]\n    let m: HashMap<K, V> = f();\n}`,
      "f();",
      "g();",
    ],
    ["a closure", `fn f() {\n    #[expect(x)]\n    let c = |a, b| a;\n}`, "|a, b|", "|a, c|"],
    [
      "a struct field with a generic type",
      `struct S {\n    #[expect(x)]\n    m: HashMap<K, V>,\n    n: u8,\n}`,
      "V>,",
      "W>,",
    ],
    [
      "a match arm with a turbofish call",
      `fn f(v: Option<u8>) -> u8 {\n    match v {\n        #[expect(x)]\n        Some(x) => f::<A, B>(x),\n        None => 0,\n    }\n}`,
      "B>(x)",
      "C>(x)",
    ],
    [
      "a fn with a where clause",
      `#[expect(x)]\nfn a() where T: Fn() -> u8 {\n    b();\n}`,
      "b();",
      "c();",
    ],
    [
      "a fn returning a generic with a const block",
      `#[expect(x)]\nfn f() -> A<{ 1 }> { g() }`,
      "g()",
      "h()",
    ],
    [
      "an impl for a generic with a const block",
      `#[expect(x)]\nimpl T<{ 1 }> for B { h }`,
      "{ h }",
      "{ k }",
    ],
    [
      "a fn with a comparison in a const block of its header",
      `#[expect(x)]\nfn f() -> A<{ 2 > 1 }, { 3 }> { g() }`,
      "g()",
      "h()",
    ],
    [
      "a tuple struct with a function bound and a const default",
      `#[expect(x)]\nstruct A<F: Fn() -> u8, const N: usize = { 1 }>(F);`,
      "(F)",
      "(G)",
    ],
    [
      "a fn with a const generic default",
      `#[expect(x)]\nfn a<const N: usize = { 1 }>() -> u8 {\n    2\n}`,
      "2",
      "3",
    ],
  ];

  test.each(shapes)("%s", (_name, source, token, replacement) => {
    expect(source.split(token)).toHaveLength(2);
    const [before] = lintAttributes(source);
    const [after] = lintAttributes(source.replace(token, replacement));
    expect(before?.item).toContain(token);
    expect(after).toBeDefined();
    expect(after?.item).not.toBe(before?.item);
  });
});

test.each([
  [
    "a comment whose text moves to the next line",
    'fn f() {\n    // then: println!("b");\n}',
    'fn f() {\n    // then:\n    println!("b");\n}',
  ],
  ["white space inside a string", 'fn f() { g("a  b"); }', 'fn f() { g("a b"); }'],
])("the item of an attribute changes with %s", (_name, before, after) => {
  const items = [before, after].map((body) => lintAttributes(`#[expect(x)]\n${body}`)[0]?.item);
  expect(items[1]).not.toBe(items[0]);
});

test("the item reads CRLF as LF and is trimmed at both ends only", () => {
  const source = "  #[expect(x)]\r\n  fn f() {\r\n      g();\r\n  }\r\n";
  expect(lintAttributes(source)[0]?.item).toBe("#[expect(x)]\n  fn f() {\n      g();\n  }");
});

test("lintAttributes reports an expect after a union used as a cast in a list", () => {
  const source = "fn f() -> [T; 2] { [#[cfg(test)] union as T, #[expect(dead_code)] b] }";
  expect(lintAttributes(source).map((attribute) => attribute.text)).toEqual([
    "#[expect(dead_code)]",
  ]);
});

test("testModules names the out-of-line test modules", () => {
  const source = `#[cfg(test)]\nmod a;\nmod b;\n#[cfg(test)]\nmod c { }\n#[cfg(test)]\n#[rustfmt::skip]\npub(crate) mod d;`;
  expect(testModules(source)).toEqual(["a", "d"]);
});

describe("testModules leaves in production", () => {
  const cases: readonly (readonly [string, string])[] = [
    [
      "a test module with a path after cfg(test)",
      `#[cfg(not(test))]\nmod x;\n#[cfg(test)]\n#[path = "x_fake.rs"]\nmod x;`,
    ],
    ["a test module with a path before cfg(test)", `#[path = "x_fake.rs"]\n#[cfg(test)]\nmod x;`],
    [
      "a test module with a path through cfg_attr",
      `#[cfg(test)]\n#[cfg_attr(unix, path = "x_unix.rs")]\nmod x;`,
    ],
    ["a test module nested in a block", `mod a {\n    #[cfg(test)]\n    mod x;\n}`],
  ];

  test.each(cases)("%s", (_name, source) => {
    expect(testModules(source)).toEqual([]);
  });
});

const taskfile = v.object({
  tasks: v.object({ "lint:rust": v.object({ cmds: v.array(v.string()) }) }),
});

const yaml: unknown = Bun.YAML.parse(await Bun.file(resolve(ROOT, "Taskfile.yml")).text());
const commands = v
  .parse(taskfile, yaml)
  .tasks["lint:rust"].cmds.filter((command) => command.startsWith("cargo clippy"));
const target = await temporary();

describe("lint:rust Clippy runs", () => {
  let crates = 0;

  /** Runs the Clippy commands on a crate of `files` until one fails. */
  async function clippy(files: (crate: string) => Readonly<Record<string, string>>) {
    const root = await temporary();
    // A name of its own, so crates that share the target folder never share artifacts.
    const crate = `probe_${++crates}`;
    await writeFiles(root, {
      "Cargo.toml": `[package]\nname = "${crate}"\nedition = "2024"\n\n[workspace]\n`,
      ...files(crate),
    });
    expect(commands).not.toEqual([]);
    for (const command of commands) {
      const result = await run(command.split(" "), root, {
        CARGO_TARGET_DIR: target,
        CLIPPY_CONF_DIR: ROOT,
      });
      if (result.code !== 0) return result;
    }
    return { code: 0, stdout: "", stderr: "" };
  }

  const lib = (body: string) => ({ "src/lib.rs": body });
  const onOption = (call: string) => `pub fn f(v: Option<u8>) -> u8 { ${call} }\n`;
  const onResult = (call: string) => `pub fn f(v: Result<u8, u8>) -> u8 { ${call} }\n`;
  const HELPER = "fn one() -> Option<u8> { Some(1) }\n";
  const UNWRAPPING_MAIN = `${HELPER}fn main() { one().unwrap(); }\n`;
  const CLEAN = "pub fn f() {}\n";
  const onConstant = (item: string) => `const V: Option<u8> = Some(1);\n${item}\n`;

  const refused: readonly (readonly [string, Record<string, string>, string])[] = [
    ["unwrap", lib(onOption("v.unwrap()")), "src/lib.rs"],
    ["expect", lib(onOption('v.expect("x")')), "src/lib.rs"],
    ["unwrap_err", lib(onResult("v.unwrap_err()")), "src/lib.rs"],
    ["expect_err", lib(onResult('v.expect_err("x")')), "src/lib.rs"],
    ["unwrap in a constant", lib(onConstant("pub const X: u8 = V.unwrap();")), "src/lib.rs"],
    ["expect in a constant", lib(onConstant('pub const X: u8 = V.expect("x");')), "src/lib.rs"],
    ["unwrap in a static", lib(onConstant("pub static X: u8 = V.unwrap();")), "src/lib.rs"],
    [
      "unwrap in an inline const block",
      lib(onConstant("pub fn f() -> u8 { const { V.unwrap() } }")),
      "src/lib.rs",
    ],
    [
      "unwrap in a binary",
      { ...lib(CLEAN), "src/bin/tool.rs": UNWRAPPING_MAIN },
      "src/bin/tool.rs",
    ],
    ["unwrap in a build script", { ...lib(CLEAN), "build.rs": UNWRAPPING_MAIN }, "build.rs"],
    [
      "unwrap under allow",
      lib(`#[allow(clippy::unwrap_used)]\n${onOption("v.unwrap()")}`),
      "src/lib.rs",
    ],
    [
      "unwrap under expect",
      lib(`#[expect(clippy::unwrap_used)]\n${onOption("v.unwrap()")}`),
      "src/lib.rs",
    ],
  ];

  test.each(refused)("refuses %s", async (_name, files, named) => {
    const { code, stderr } = await clippy(() => files);
    expect(code).not.toBe(0);
    expect(stderr).toContain(named);
  });

  test("passes unwrap in test code", async () => {
    const unwraps = "#[test]\nfn t() { one().unwrap(); }\n";
    const result = await clippy((crate) => ({
      "src/lib.rs": `pub ${HELPER}#[cfg(test)]\nmod tests {\n    use super::one;\n${unwraps}}\n`,
      "tests/t.rs": `use ${crate}::one;\n${unwraps}`,
    }));
    expect(result).toMatchObject({ code: 0 });
  });
});

const refusalsOf = (source: string) => lintAttributes(source).map((found) => found.refusal);

describe("lintAttributes refuses an attribute that covers a module file", () => {
  const forms: readonly (readonly [string, string])[] = [
    ["a private module", "mod child;"],
    ["a public module", "pub mod child;"],
    ["a module visible in a path", "pub(in crate::a) mod child;"],
    ["a raw name", "mod r#type;"],
    ["further attributes", '#[path = "x.rs"]\nmod child;'],
    ["a macro visibility and name", "$v mod $name;"],
    ["an inline module that declares one", "mod a {\n    pub mod child;\n}"],
    ["an inline module that includes one", 'mod a {\n    include!("child.rs");\n}'],
    ["a function that includes one", 'fn f() {\n    include! ("child.rs");\n}'],
  ];
  const attributes = [
    "#[expect(dead_code)]",
    "#[rustfmt::skip]",
    "#[cfg_attr(unix, expect(dead_code))]",
    "#[cfg_attr(rustfmt, rustfmt::skip)]",
  ];

  for (const [name, item] of forms) {
    test.each(attributes)(`%s on ${name}`, (attribute) => {
      expect(refusalsOf(`${attribute}\n${item}`)).toEqual(["it covers a whole file"]);
    });
  }

  test("an inline module with its body stays approvable", () => {
    expect(refusalsOf('#[expect(dead_code)]\nmod a {\n    fn f() { "mod x;"; }\n}')).toEqual([
      undefined,
    ]);
  });

  test("allow keeps its own refusal", () => {
    expect(refusalsOf("#[allow(dead_code)]\nmod child;")).toEqual(["use `#[expect]`"]);
  });
});

test.each([
  "#[rustfmt::r#skip]",
  "#[r#rustfmt::r#skip]",
  "#[rustfmt ::\n skip]",
  "#[rustfmt_skip]",
  "#[r#rustfmt_skip]",
  "#[cfg_attr(rustfmt, rustfmt_skip)]",
  "#[cfg_attr(rustfmt, rustfmt::r#skip)]",
])("lintAttributes reports %s", (attribute) => {
  expect(lintAttributes(`${attribute}\nfn f() {}`)).toHaveLength(1);
});

test.each(["async", "async move", "static", "static move", "static async move", "move"])(
  "a test closure after %s ends at its comma in a list",
  (keywords) => {
    for (const parameters of ["|x: u8|", "||"]) {
      const source = `fn f() { [#[cfg(test)] ${keywords} ${parameters} x, #[expect(clippy::identity_op)] (b + 0)] }`;
      expect(lintAttributes(source).map((found) => found.text)).toEqual([
        "#[expect(clippy::identity_op)]",
      ]);
    }
  },
);
