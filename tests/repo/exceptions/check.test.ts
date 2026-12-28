import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import { cleanupTemp } from "../../../packages/repo-git/tests/support/temp.ts";
import { ROOT } from "../helpers.ts";
import { temporaryProject } from "./support.ts";

afterAll(() => {
  cleanupTemp();
});

const SCRIPT = join(ROOT, "scripts/lint/check-exceptions.ts");
const LEVEL = {
  lint: { plugins: [], jsPlugins: [], categories: {}, rules: { "eslint/no-console": "error" } },
  typecheck: {},
  clippy: {},
};
const EXAMPLE =
  "/* oxlint-disable livespec/approved-exceptions, typescript/no-explicit-any */\nexport const c: any = 1;\n";
const TEST_PATTERN = "packages/*/tests/**";

type Entry = Readonly<Record<string, string>>;

const approval = (content: string, file = ".oxlintrc.json", kind = "configuration"): Entry => ({
  kind,
  file,
  content,
  reason: "r",
  approvedBy: "owner",
});

type Setup = {
  readonly config?: Readonly<Record<string, unknown>>;
  readonly entries?: readonly unknown[];
  readonly files?: Readonly<Record<string, string>>;
};

async function run(root: string) {
  const proc = Bun.spawn(["bun", SCRIPT, root], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
  return { stderr, code };
}

async function check({ config = {}, entries = [], files = {} }: Setup) {
  const root = await temporaryProject({
    ".oxlintrc.json": JSON.stringify({ rules: { "eslint/no-console": "error" }, ...config }),
    "lint/strict-level.json": JSON.stringify(LEVEL),
    "lint/exceptions.json": JSON.stringify(entries),
    ...files,
  });
  return run(root);
}

const testSettings = { settings: { livespec: { testFiles: [TEST_PATTERN] } } };
const testApproval = approval(`settings.livespec.testFiles: ${TEST_PATTERN}`);

test("the acceptance example fails", async () => {
  const { stderr, code } = await check({ files: { "packages/a/src/c.ts": EXAMPLE } });

  expect(code).toBe(1);
  expect(stderr).toContain("packages/a/src/c.ts:1: suppression cannot be approved");
  expect(stderr).toContain("it covers the rest of the file");
  expect(stderr).toContain("oxlint-disable livespec/approved-exceptions");
});

test("the same example in a test file passes", async () => {
  const result = await check({
    config: testSettings,
    entries: [testApproval],
    files: { "packages/a/tests/c.ts": EXAMPLE },
  });

  expect(result).toEqual({ stderr: "", code: 0 });
});

test.each([
  [
    "a rule turned off",
    { rules: { "eslint/no-console": "off" } },
    "rules.no-console: off",
  ] as const,
  ["an ignore pattern", { ignorePatterns: ["a/**"] }, "ignorePatterns: a/**"] as const,
  ["a test pattern", testSettings, testApproval.content ?? ""] as const,
])("%s fails without an entry and passes with one", async (_name, config, content) => {
  const refused = await check({ config });
  expect(refused.code).toBe(1);
  expect(refused.stderr).toBe(
    `.oxlintrc.json: configuration without an approved entry in lint/exceptions.json: ${content}\n`,
  );

  expect(await check({ config, entries: [approval(content)] })).toEqual({ stderr: "", code: 0 });
});

test("an ignore pattern removed with its entry passes", async () => {
  const config = { ignorePatterns: ["a/**"] };
  const approved = approval("ignorePatterns: a/**");
  const withConfigAndEntry = await check({ config, entries: [approved] });
  expect(withConfigAndEntry).toEqual({ stderr: "", code: 0 });

  expect(await check({ entries: [] })).toEqual({ stderr: "", code: 0 });
});

test("an entry that matches nothing fails", async () => {
  const { stderr, code } = await check({
    entries: [approval("} catch {}", "packages/a/src/c.ts", "suppression")],
  });

  expect(code).toBe(1);
  expect(stderr).toBe(
    "lint/exceptions.json[0]: matches no suppression in packages/a/src/c.ts: } catch {}\n",
  );
});

test("a malformed entry fails", async () => {
  const { stderr, code } = await check({
    entries: [{ kind: "configuration", file: "a", content: "b", approvedBy: "owner" }],
    files: { "packages/a/src/c.ts": EXAMPLE },
  });

  expect(code).toBe(1);
  expect(stderr).toBe('lint/exceptions.json[0]: missing field "reason"\n');
});

test("a script is checked", async () => {
  const { stderr, code } = await check({
    files: { "scripts/x.ts": "// oxlint-disable-next-line no-console\nconsole.log(1);\n" },
  });

  expect(code).toBe(1);
  expect(stderr).toContain("scripts/x.ts:1: suppression without an approved entry");
});

test("the repository passes", async () => {
  expect(await run(ROOT)).toEqual({ stderr: "", code: 0 });
});

test("content over several lines is reported on one line, escaped as in the registry", async () => {
  const { stderr, code } = await check({
    files: { "packages/a/src/c.ts": "// oxlint-disable-next-line no-empty\n} catch {}\n" },
  });

  expect(code).toBe(1);
  expect(stderr).toBe(
    "packages/a/src/c.ts:1: suppression without an approved entry in lint/exceptions.json: // oxlint-disable-next-line no-empty\\n} catch {}\n",
  );
});

test.each([
  ["a Rust lint attribute", "crates/a/src/lib.rs", "#[expect(dead_code)]\nfn f() {}\n"],
  ["a stray formatter configuration", ".prettierrc", "{}\n"],
  ["a [fmt] exclusion", "bunfig.toml", '[fmt]\nignorePatterns = ["a/**"]\n'],
  ["a loosened tsconfig", "tsconfig.json", '{ "compilerOptions": { "strict": false } }\n'],
  ["a further tool configuration", "rustfmt.toml", "max_width = 200\n"],
])("%s fails and names the file", async (_name, file, content) => {
  const { stderr, code } = await check({ files: { [file]: content } });

  expect(code).toBe(1);
  expect(stderr).toMatch(new RegExp(`^${file.replaceAll(".", "\\.")}(:\\d+)?: `, "m"));
});

test.each(["lint/exceptions.json", "lint/strict-level.json"])(
  "a missing %s fails and is named",
  async (missing) => {
    const present = {
      "lint/exceptions.json": "[]",
      "lint/strict-level.json": JSON.stringify(LEVEL),
    };
    const root = await temporaryProject(
      Object.fromEntries(Object.entries(present).filter(([file]) => file !== missing)),
    );
    const { stderr, code } = await run(root);

    expect(code).toBe(1);
    expect(stderr).toMatch(new RegExp(`ENOENT.*${missing}`));
  },
);

test("an approved expect passes, and fails once its item changes", async () => {
  const file = "crates/a/src/lib.rs";
  const approved = "#[expect(dead_code)]\nfn f() {}";
  const entries = [approval(approved, file, "suppression")];
  const source = (body: string) => ({ [file]: `#[expect(dead_code)]\nfn f() {${body}}\n` });

  expect(await check({ entries, files: source("") })).toEqual({ stderr: "", code: 0 });

  const changed = "#[expect(dead_code)]\\nfn f() { g(); }";
  expect(await check({ entries, files: source(" g(); ") })).toEqual({
    stderr:
      `${file}:1: suppression without an approved entry in lint/exceptions.json: ${changed}\n` +
      `lint/exceptions.json[0]: matches no suppression in ${file}: #[expect(dead_code)]\\nfn f() {}\n`,
    code: 1,
  });
});

test("a line break that brings a commented call to life drops the approval", async () => {
  const file = "crates/a/src/lib.rs";
  const item = (body: string) => `#[expect(dead_code)]\nfn f() {\n    ${body}\n}`;
  const approved = item('// then: println!("b");');
  const entries = [approval(approved, file, "suppression")];

  expect(await check({ entries, files: { [file]: approved } })).toEqual({ stderr: "", code: 0 });

  const edited = await check({
    entries,
    files: { [file]: item('// then:\n    println!("b");') },
  });
  expect(edited.code).toBe(1);
  expect(edited.stderr).toContain("suppression without an approved entry");
  expect(edited.stderr).toContain("lint/exceptions.json[0]: matches no suppression");
});

test("a component script block that bun fmt skips fails and names the file", async () => {
  const { stderr, code } = await check({
    files: { "apps/web/src/a.svelte": '<script lang="coffee">\n</script>\n' },
  });

  expect(code).toBe(1);
  expect(stderr).toBe(
    'apps/web/src/a.svelte:1: suppression cannot be approved (bun fmt skips this script block): <script lang="coffee">\n',
  );
});
