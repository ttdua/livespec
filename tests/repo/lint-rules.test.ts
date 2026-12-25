import { afterAll, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, matchesGlob } from "node:path";
import * as v from "valibot";
import { ROOT, readJson } from "./helpers";

const DIR = "tests/repo/fixtures/lint";
const FIXTURE = `${DIR}/floating-async-expect.ts`;

/** Lints the fixture with the repository's bun:test plugin only; returns the reported line numbers. */
async function reportedLines(): Promise<string[]> {
  const proc = Bun.spawn(
    [
      "bun",
      "lint",
      "--no-script",
      "-f",
      "unix",
      "-c",
      "tests/repo/fixtures/lint-config/bun-test.oxlintrc.json",
      "--no-ignore",
      FIXTURE,
    ],
    { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
  );
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  return out
    .split("\n")
    .filter((line) => line.startsWith(FIXTURE) && line.includes("livespec(await-async-expect)"))
    .map((line) => line.split(":")[1] ?? "");
}

test("async bun:test assertions that are neither awaited nor returned fail lint", async () => {
  expect(await reportedLines()).toEqual(["6", "7"]);
});

test("the repository lint config enables the bun:test rule", async () => {
  const config: unknown = await Bun.file(`${ROOT}/.oxlintrc.json`).json();
  expect(config).toMatchObject({
    jsPlugins: ["./scripts/lint/livespec-plugin.ts"],
    rules: { "livespec/await-async-expect": "error" },
  });
});

/** Lints `files` with `config`; returns `<line> <rule>` per finding. */
async function findings(config: string, files: readonly string[]): Promise<string[]> {
  const proc = Bun.spawn(
    ["bun", "lint", "--no-script", "-f", "unix", "-c", config, "--no-ignore", ...files],
    {
      cwd: ROOT,
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  return out
    .split("\n")
    .map((line) => /^[^:]+:(\d+):\d+: .*\[\w+\/([^\]]+)\]$/.exec(line))
    .filter((m) => m !== null)
    .map((m) => `${m[1] ?? ""} ${m[2] ?? ""}`);
}

const PROD_CONFIG = "tests/repo/fixtures/lint-config/production.oxlintrc.json";

test("production code may only disable rules through an approved exception", async () => {
  expect(
    await findings(PROD_CONFIG, ["tests/repo/fixtures/lint/production/unapproved.ts"]),
  ).toEqual([
    "1 livespec(approved-exceptions)",
    "5 livespec(approved-exceptions)",
    "7 livespec(approved-exceptions)",
  ]);
});

test("test code may disable rules without an approved exception", async () => {
  expect(await findings(PROD_CONFIG, ["tests/repo/fixtures/lint/testing/allowed.ts"])).toEqual([]);
});

test("every approved exception still matches a suppression in production code", async () => {
  const proc = Bun.spawn(["bun", "scripts/lint/check-exceptions.ts"], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(await new Response(proc.stderr).text()).toBe("");
  expect(await proc.exited).toBe(0);
});

test("an approved exception whose suppression is gone is reported as stale", async () => {
  const proc = Bun.spawn(
    [
      "bun",
      "scripts/lint/check-exceptions.ts",
      "tests/repo/fixtures/lint-config/stale-exceptions.json",
    ],
    { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
  );
  expect(await new Response(proc.stderr).text()).toContain(
    "no suppression of no-console above `gone();`",
  );
  expect(await proc.exited).toBe(1);
});

const dirs: string[] = [];

afterAll(async () => {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempFile(name: string, content: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "lint-rules-"));
  dirs.push(dir);
  const path = join(dir, name);
  await Bun.write(path, content);
  return path;
}

/** `bun lint --doctor` output, which lists the configured rules that do not run; it exits 0 anyway. */
async function doctor(...args: string[]): Promise<string> {
  const proc = Bun.spawn(["bun", "lint", "--no-script", "--type-aware", "--doctor", ...args], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return out + err;
}

/** The heading `--doctor` prints above the configured rules it cannot run. */
const RULES_NOT_RUN = /rules? do(es)? not run/;

test("every configured rule runs", async () => {
  const out = await doctor();

  expect(out).toContain("rules run natively");
  expect(out).not.toMatch(RULES_NOT_RUN);
});

test("the doctor check notices an unknown rule", async () => {
  const config = await tempFile(
    "unknown-rule.oxlintrc.json",
    JSON.stringify({ rules: { "eslint/no-such-rule": "error" } }),
  );

  const out = await doctor("-c", config);

  expect(out).toMatch(RULES_NOT_RUN);
  expect(out).toContain("is not supported: no-such-rule");
});

/**
 * Writes `files` and `config` to a temporary folder, lints it there and returns the
 * sorted finding lines (`[Error/…]`). Paths in the output are relative to that folder.
 */
async function lintTree(
  config: Record<string, unknown>,
  files: Record<string, string>,
): Promise<string[]> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "lint-tree-")));
  dirs.push(dir);
  await Bun.write(join(dir, ".oxlintrc.json"), JSON.stringify(config));
  await Bun.write(join(dir, "lint/exceptions.json"), "[]");
  for (const [path, content] of Object.entries(files)) {
    await Bun.write(join(dir, path), content);
  }
  const proc = Bun.spawn(
    ["bun", "lint", "--no-script", "-f", "unix", "-c", ".oxlintrc.json", "."],
    {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  return out
    .split("\n")
    .filter((line) => line.includes("[Error/"))
    .toSorted();
}

const NO_TEST_CODE_CONFIG = {
  jsPlugins: [join(ROOT, "scripts/lint/livespec-plugin.ts")],
  rules: { "livespec/no-test-code-in-src": "error" },
};

const EXPORT_ONE = "export const a = 1;\n";
const BUN_TEST_IMPORT = 'import { test } from "bun:test";\ntest("a", () => {});\n';

test("test code in a production folder is refused with the folder it belongs in", async () => {
  const names = [
    "packages/a/src/x.test.ts",
    "packages/a/src/x.spec.ts",
    "packages/a/src/x.fake.ts",
    "packages/a/src/fake.ts",
    "packages/a/src/testing.ts",
    "packages/a/src/testkit.ts",
    "packages/a/src/test-support.ts",
    "packages/a/src/x-test-kit.ts",
    "packages/a/src/fake.tsx",
    "packages/a/src/x.test.svelte.ts",
    "packages/a/src/x.test.d.ts",
    "packages/a/src/fake.svelte.ts",
    "packages/a/src/testing.mjs",
    "packages/a/src/testing/x.ts",
    "packages/a/src/fakes/x.ts",
    "packages/a/src/test/x.ts",
    "packages/a/src/tests/x.ts",
    "packages/a/src/test-support/x.ts",
  ];
  const files: Record<string, string> = {
    "apps/web/src/lib/fakes/x.ts": EXPORT_ONE,
  };
  for (const name of names) files[name] = EXPORT_ONE;

  const lines = await lintTree(NO_TEST_CODE_CONFIG, files);

  expect(lines).toHaveLength(names.length + 1);
  for (const name of names) {
    expect(lines.join("\n")).toContain(
      `${name}:1:1: Test code in a production folder; move it to packages/a/tests/. [Error/livespec(no-test-code-in-src)]`,
    );
  }
  expect(lines.join("\n")).toContain(
    "apps/web/src/lib/fakes/x.ts:1:1: Test code in a production folder; move it to tests/web/. [Error/livespec(no-test-code-in-src)]",
  );
});

test("a bun:test import in a production folder is refused", async () => {
  const lines = await lintTree(NO_TEST_CODE_CONFIG, {
    "packages/a/src/i.ts": BUN_TEST_IMPORT,
    "packages/a/src/d.ts": 'export const m = import("bun:test");\n',
    "packages/a/src/r.ts": 'export { test } from "bun:test";\n',
    "packages/a/src/s.ts": 'export * from "bun:test";\n',
    "apps/web/src/Q.svelte": '<script lang="ts">\n  import { test } from "bun:test";\n</script>\n',
  });

  expect(lines).toHaveLength(5);
  expect(lines.filter((line) => line.includes("bun:test in production code"))).toHaveLength(5);
});

test("ordinary names and test folders are not reported", async () => {
  const lines = await lintTree(NO_TEST_CODE_CONFIG, {
    "packages/a/src/harness.ts": EXPORT_ONE,
    "packages/a/src/latest.ts": EXPORT_ONE,
    "packages/a/src/latest.svelte.ts": EXPORT_ONE,
    "packages/a/src/contest.ts": EXPORT_ONE,
    "packages/a/src/noop.ts": EXPORT_ONE,
    "packages/a/src/testimony/x.ts": EXPORT_ONE,
    "packages/a/tests/x.test.ts": BUN_TEST_IMPORT,
  });

  expect(lines).toEqual([]);
});

test("a lint error in a component script is reported", async () => {
  const component = await tempFile("Broken.svelte", '<script lang="ts">\n  debugger;\n</script>\n');
  const proc = Bun.spawn(
    ["bun", "lint", "--no-script", "-c", ".oxlintrc.json", "--no-ignore", component],
    { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
  );
  const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);

  expect(out).toContain("Broken.svelte");
  expect(out).toContain("no-debugger");
  expect(code).not.toBe(0);
});

const TEST_FILE_PATTERNS = [
  "packages/*/tests/**",
  "tests/**",
  "e2e/**",
  "e2e.config.ts",
  "crates/*/tests/**",
];

const lintConfig = v.looseObject({
  jsPlugins: v.optional(v.array(v.string())),
  settings: v.object({ livespec: v.object({ testFiles: v.array(v.string()) }) }),
  overrides: v.array(
    v.object({ files: v.array(v.string()), rules: v.record(v.string(), v.unknown()) }),
  ),
});

test("no lint pattern can turn a file in src into test code", async () => {
  const config = await readJson(".oxlintrc.json", lintConfig);
  const testFiles = config.settings.livespec.testFiles;
  // A second override could relax the rules in src/ without showing up below.
  expect(config.overrides).toHaveLength(1);
  const overrideFiles = config.overrides[0]?.files ?? [];
  expect(testFiles).toEqual(TEST_FILE_PATTERNS);
  expect(overrideFiles).toEqual(TEST_FILE_PATTERNS);

  const production = [
    "packages/a/src/x.test.ts",
    "packages/a/src/harness.ts",
    "packages/a/src/scripts/x.ts",
    "packages/a/src/testing/x.ts",
    "apps/web/src/lib/fakes/x.ts",
    "scripts/x.ts",
    "packages/a/scripts/x.ts",
  ];
  const matched = production.filter((file) =>
    [...testFiles, ...overrideFiles].some((pattern) => matchesGlob(file, pattern)),
  );
  expect(matched).toEqual([]);
});

test("scripts follow the production rules", async () => {
  const config = await readJson(".oxlintrc.json", lintConfig);
  const source =
    'const m = new Map<string, string>();\nexport const x = m.get("a")!;\nconsole.log(x);\n';

  const lines = await lintTree(
    { ...config, jsPlugins: (config.jsPlugins ?? []).map((plugin) => join(ROOT, plugin)) },
    { "scripts/x.ts": source, "packages/a/scripts/x.ts": source },
  );

  expect(lines).toHaveLength(4);
  for (const rule of ["no-non-null-assertion", "no-console"]) {
    expect(lines.filter((line) => line.includes(rule))).toHaveLength(2);
  }
});

test("a file name does not relax the rules", async () => {
  const config = await readJson(".oxlintrc.json", lintConfig);
  const source = 'const m = new Map<string, string>();\nexport const x = m.get("a")!;\n';

  const lines = await lintTree(
    { ...config, jsPlugins: (config.jsPlugins ?? []).map((plugin) => join(ROOT, plugin)) },
    { "packages/a/src/harness.ts": source, "packages/a/tests/x.ts": source },
  );

  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain("packages/a/src/harness.ts:");
  expect(lines[0]).toContain("no-non-null-assertion");
});

test("the fork is not linted", async () => {
  const config = await readJson(".oxlintrc.json", lintConfig);
  const source = "debugger;\n";

  const lines = await lintTree(
    { ...config, jsPlugins: (config.jsPlugins ?? []).map((plugin) => join(ROOT, plugin)) },
    {
      "packages/adapter-bun/src/handler.js": source,
      "packages/adapter-bun/test/a.test.ts": source,
      "packages/a/src/a.ts": source,
    },
  );

  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain("packages/a/src/a.ts:");
  expect(lines[0]).toContain("no-debugger");
});

const NO_DROPPED_CALL_CONFIG = {
  jsPlugins: [join(ROOT, "scripts/lint/livespec-plugin.ts")],
  rules: { "livespec/no-dropped-call-in-component": "error" },
};

/** Lints each of `scripts` as the instance script of its own component; returns the refused ones. */
async function refusedScripts(scripts: readonly string[]): Promise<string[]> {
  const files = scripts.map((code, index): [string, string] => [
    `apps/web/src/C${String(index)}.svelte`,
    `<script lang="ts">\n${code}\n</script>\n`,
  ]);
  const lines = await lintTree(NO_DROPPED_CALL_CONFIG, Object.fromEntries(files));
  return scripts.filter((_, index) =>
    lines.some((line) => line.startsWith(`apps/web/src/C${String(index)}.svelte:2:`)),
  );
}

test("a call whose result is dropped in a component script is refused", async () => {
  const dropped = [
    "load();",
    "api.load();",
    "api?.load();",
    "ready && load();",
    "ready ? load() : undefined;",
    "load().then(show);",
    "load().catch();",
    "new Promise(run);",
    'import("./a.ts");',
    "const save = () => { load(); };",
    "$effect(() => { load(); });",
    "if (ready) load();",
    "setConfig(value);",
    "function f() { useThing(); }",
  ];

  expect(await refusedScripts(dropped)).toEqual(dropped);
});

test("a handled call in a component script is accepted", async () => {
  const handled = [
    "await load();",
    "void load();",
    "load().catch(report);",
    "const result = load();",
    "count += 1;",
    "count++;",
    "const save = () => load();",
    "$effect(() => scroll.attach(list));",
    "$effect.pre(() => undefined);",
    "$inspect(count);",
    "useThing(() => id);",
    "setThing(useThing());",
  ];

  expect(await refusedScripts(handled)).toEqual([]);
});

test("the module script is checked and other files are left to the type-aware rules", async () => {
  const lines = await lintTree(NO_DROPPED_CALL_CONFIG, {
    "apps/web/src/A.svelte": '<script lang="ts" module>\n  load();\n</script>\n',
    "apps/web/src/a.svelte.ts": "load();\n",
    "apps/web/src/a.ts": "load();\n",
  });

  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain("apps/web/src/A.svelte:2:");
});

test("the repository configuration refuses a dropped call in a component", async () => {
  const config = await readJson(
    ".oxlintrc.json",
    v.looseObject({ jsPlugins: v.array(v.string()) }),
  );

  const lines = await lintTree(
    { ...config, jsPlugins: config.jsPlugins.map((plugin) => join(ROOT, plugin)) },
    { "apps/web/src/A.svelte": '<script lang="ts">\n  load();\n</script>\n' },
  );

  expect(lines.join("\n")).toContain("livespec(no-dropped-call-in-component)");
});

const TYPE_AWARE_SCRIPT = `const load = async (): Promise<number> => 1;
load();
const names = new Map<string, string>();
console.log(names.get("a")!);
`;

/** When this fails, bun lint reads types in components: `livespec/no-dropped-call-in-component` can go. */
test("type-aware rules do not run in a component script", async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "lint-type-aware-")));
  dirs.push(dir);
  await Bun.write(
    join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true }, include: ["src"] }),
  );
  await Bun.write(
    join(dir, ".oxlintrc.json"),
    JSON.stringify({
      plugins: ["typescript"],
      rules: {
        "typescript/no-floating-promises": "error",
        "typescript/no-non-null-assertion": "error",
      },
    }),
  );
  await Bun.write(join(dir, "src/a.ts"), TYPE_AWARE_SCRIPT);
  await Bun.write(join(dir, "src/A.svelte"), `<script lang="ts">\n${TYPE_AWARE_SCRIPT}</script>\n`);
  const proc = Bun.spawn(["bun", "lint", "--no-script", "--type-aware", "-f", "unix", "."], {
    cwd: dir,
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  const reported = (rule: string): string[] =>
    out
      .split("\n")
      .filter((line) => line.includes(rule))
      .map((line) => line.split(":")[0] ?? "")
      .toSorted();

  expect(reported("no-non-null-assertion")).toEqual(["src/A.svelte", "src/a.ts"]);
  expect(reported("no-floating-promises")).toEqual(["src/a.ts"]);
});
