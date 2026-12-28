import { afterAll, expect, test } from "bun:test";
import { cleanupTemp } from "../../../packages/repo-git/tests/support/temp.ts";
import { openProject } from "../../../scripts/lint/exceptions/project.ts";
import type { Finding } from "../../../scripts/lint/exceptions/registry.ts";
import { toolConfigFindings } from "../../../scripts/lint/exceptions/tool-config.ts";
import { temporaryProject } from "./support.ts";

afterAll(() => {
  cleanupTemp();
});

const LEVEL = { "allow-unwrap-in-consts": false, "allow-expect-in-consts": false };
const CLIPPY = "allow-unwrap-in-consts = false\nallow-expect-in-consts = false\n";

async function findings(files: Readonly<Record<string, string>>): Promise<readonly Finding[]> {
  const root = await temporaryProject({ "clippy.toml": CLIPPY, ...files });
  return toolConfigFindings(openProject(root), LEVEL);
}

test("a project at the level gives nothing", async () => {
  expect(await findings({ "apps/web/vite.config.ts": "export default {};\n" })).toEqual([]);
});

test.each([
  [
    "a loosened value",
    "allow-unwrap-in-consts = true\nallow-expect-in-consts = false\n",
    ["allow-unwrap-in-consts: true"],
  ],
  ["a missing key", "allow-expect-in-consts = false\n", ["allow-unwrap-in-consts: missing"]],
  ["an unknown key", `${CLIPPY}msrv = "1.0"\n`, ['msrv: "1.0"']],
])("clippy.toml: %s", async (_name, text, expected) => {
  expect(await findings({ "clippy.toml": text })).toEqual(
    expected.map((content) => ({ file: "clippy.toml", content })),
  );
});

test("a missing root clippy.toml is reported", async () => {
  const root = await temporaryProject({});
  expect(toolConfigFindings(openProject(root), LEVEL)).toEqual([
    { file: "clippy.toml", content: "allow-unwrap-in-consts: missing" },
    { file: "clippy.toml", content: "allow-expect-in-consts: missing" },
  ]);
});

test.each([
  ['[lints.rust]\ndead_code = "allow"\n', ["lints.rust.dead_code: allow"]],
  [
    '[workspace.lints.clippy]\ntodo = { level = "allow", priority = 1 }\n',
    ["workspace.lints.clippy.todo: allow"],
  ],
  ['[lints]\nrust = { dead_code = "allow" }\n', ["lints.rust.dead_code: allow"]],
  ['lints.rust.dead_code = "allow"\n', ["lints.rust.dead_code: allow"]],
  ['[lints.rust]\na = "deny"\nb = "forbid"\nc = { level = "warn", priority = -1 }\n', []],
  ["[lints]\nworkspace = true\n", []],
  ["lints = 1\n", ["lints: 1"]],
  ['[lints]\nrust = "allow"\n', ['lints.rust: "allow"']],
  ["[workspace]\nlints = []\n", ["workspace.lints: []"]],
  ["[lints.rust]\ndead_code = 0\n", ["lints.rust.dead_code: 0"]],
  ["[lints.rust]\ndead_code = { priority = 1 }\n", ['lints.rust.dead_code: {"priority":1}']],
  [
    '[lints.rust]\nunexpected_cfgs = { level = "deny", check-cfg = ["cfg(x)"] }\n',
    ['lints.rust.unexpected_cfgs: {"level":"deny","check-cfg":["cfg(x)"]}'],
  ],
])("Cargo.toml: %j", async (text, expected) => {
  expect(await findings({ "crates/a/Cargo.toml": text })).toEqual(
    expected.map((content) => ({ file: "crates/a/Cargo.toml", content })),
  );
});

test("a Cargo.toml under a test folder is read as well", async () => {
  const file = "tests/fixtures/crate/Cargo.toml";
  expect(await findings({ [file]: '[lints.rust]\ndead_code = "allow"\n' })).toEqual([
    { file, content: "lints.rust.dead_code: allow" },
  ]);
});

test.each([
  "crates/a/clippy.toml",
  ".clippy.toml",
  "rustfmt.toml",
  "crates/a/.rustfmt.toml",
  ".cargo/config.toml",
  "crates/a/.cargo/config",
  ".golangci.yml",
  ".golangci.yaml",
  "crates/a/.golangci.toml",
  ".golangci.json",
])("a further configuration file is reported with its text: %s", async (file) => {
  expect(await findings({ [file]: "\r\n  a = 1\r\n  b = 2\r\n\r\n" })).toEqual([
    { file, content: "a = 1\n  b = 2" },
  ]);
});

test.each(["warningFilter", "onwarn"])("a Svelte warning filter is refused: %s", async (word) => {
  const file = "apps/web/vite.config.ts";
  expect(await findings({ [file]: `export default { ${word}: () => {} };\n` })).toEqual([
    { file, content: word, refusal: "it hides Svelte warnings" },
  ]);
});

test.each(["apps/web/vite.config.js", "apps/web/vite.config.mjs", "apps/web/svelte.config.js"])(
  "a Svelte warning filter is refused in a further configuration: %s",
  async (file) => {
    expect(
      await findings({
        "apps/web/vite.config.ts": "export default {};\n",
        [file]: "export default { onwarn: () => {} };\n",
      }),
    ).toEqual([{ file, content: "onwarn", refusal: "it hides Svelte warnings" }]);
  },
);

test.each(["clippy.toml", "Cargo.toml"])(
  "a file the parser refuses is an error: %s",
  async (file) => {
    const root = await temporaryProject({ "clippy.toml": CLIPPY, [file]: "x = \n" });
    expect(() => toolConfigFindings(openProject(root), LEVEL)).toThrow(`${file}: `);
  },
);

test.each([
  "crates/a/Clippy.toml",
  ".Clippy.toml",
  "RustFmt.toml",
  "crates/a/.RUSTFMT.toml",
  ".Cargo/config.toml",
  "crates/a/.cargo/Config",
  ".GolangCI.yml",
])("a further configuration is found in any letter case: %s", async (file) => {
  expect(await findings({ [file]: "a = 1\n" })).toEqual([{ file, content: "a = 1" }]);
});

test("a manifest is read in any letter case", async () => {
  const file = "crates/a/cargo.TOML";
  expect(await findings({ [file]: '[lints.rust]\ndead_code = "allow"\n' })).toEqual([
    { file, content: "lints.rust.dead_code: allow" },
  ]);
});

test.each(["apps/web/Vite.Config.ts", "apps/web/SVELTE.config.js"])(
  "a Svelte warning filter is refused in %s",
  async (file) => {
    expect(await findings({ [file]: "export default { onwarn: 1 };\n" })).toEqual([
      { file, content: "onwarn", refusal: "it hides Svelte warnings" },
    ]);
  },
);
