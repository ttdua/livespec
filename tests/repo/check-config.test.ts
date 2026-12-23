import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import * as v from "valibot";
import { withoutGitEnv } from "../../packages/repo-git/tests/support/temp";
import { ROOT, readJson } from "./helpers";

const FORMAT_EXCLUSIONS = [
  "docs/**",
  "openspec/**",
  "LICENSE.md",
  "packages/adapter-bun/**",
  "packages/packs/bundled/**",
  "packages/durable-docs/tests/domain/fixtures/**",
  "packages/forge/tests/fixtures/**",
  "tests/repo/fixtures/remote-files/**",
  "tests/repo/fixtures/typecheck-error/**",
];
const LINT_EXCLUSIONS = [
  "packages/adapter-bun/**",
  "tests/repo/fixtures/remote-files/**",
  "tests/repo/fixtures/lint/**",
  "tests/repo/fixtures/typecheck-error/**",
];

const ALLOWED_CONFIGS: ReadonlySet<string> = new Set(["bunfig.toml", ".oxlintrc.json"]);
const CONFIG_NAMES: ReadonlySet<string> = new Set([
  "bunfig.toml",
  ".eslintignore",
  ".prettierignore",
]);
const CONFIG_PREFIXES = [
  ".oxlintrc",
  ".oxfmtrc",
  "oxlint.config.",
  "oxfmt.config.",
  ".prettierrc",
  "prettier.config.",
];

/** The paths among `files`, other than the two root files, that `bun lint` or `bun fmt` read as configuration. */
function strayConfigFiles(files: readonly string[]): string[] {
  return files.filter((file) => {
    const name = basename(file);
    return (
      !ALLOWED_CONFIGS.has(file) &&
      (CONFIG_NAMES.has(name) || CONFIG_PREFIXES.some((prefix) => name.startsWith(prefix)))
    );
  });
}

/** Whether a parsed `package.json` configures Prettier, which `bun fmt` reads. */
function hasPrettierKey(manifest: Readonly<Record<string, unknown>>): boolean {
  return "prettier" in manifest;
}

const formatSection = v.strictObject({
  printWidth: v.literal(100),
  ignorePatterns: v.array(v.string()),
});

/** Files git tracks or would track under `root` that exist on disk. */
function repositoryFiles(root: string = ROOT): string[] {
  const proc = Bun.spawnSync(
    ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    {
      cwd: root,
      env: withoutGitEnv(process.env),
    },
  );
  if (proc.exitCode !== 0) throw new Error(`git ls-files failed: ${proc.stderr.toString()}`);
  return proc.stdout
    .toString()
    .split("\0")
    .filter((file) => file !== "" && existsSync(resolve(root, file)));
}

const bunfig = async (): Promise<unknown> =>
  Bun.TOML.parse(await Bun.file(resolve(ROOT, "bunfig.toml")).text());

test("exclusions are exactly the named ones", async () => {
  const lint = await readJson(".oxlintrc.json", v.object({ ignorePatterns: v.array(v.string()) }));
  const format = v.parse(v.object({ fmt: formatSection }), await bunfig());

  expect(lint.ignorePatterns).toEqual(LINT_EXCLUSIONS);
  expect(format.fmt.ignorePatterns).toEqual(FORMAT_EXCLUSIONS);
});

test("bunfig.toml configures only the formatter", async () => {
  expect(Object.keys(v.parse(v.record(v.string(), v.unknown()), await bunfig()))).toEqual(["fmt"]);
});

test("no other file configures lint or format", async () => {
  const files = repositoryFiles();
  expect(strayConfigFiles(files)).toEqual([]);

  const manifests = files.filter((file) => basename(file) === "package.json");
  expect(manifests).toContain("package.json");
  const withPrettier = await Promise.all(
    manifests.map(async (file) => {
      const manifest = await readJson(file, v.record(v.string(), v.unknown()));
      return hasPrettierKey(manifest) ? file : undefined;
    }),
  );
  expect(withPrettier.filter((file) => file !== undefined)).toEqual([]);
});

test("stray configuration files are recognised", () => {
  expect(
    strayConfigFiles([
      "bunfig.toml",
      ".oxlintrc.json",
      "tests/repo/fixtures/lint-config/production.oxlintrc.json",
      "a.ts",
    ]),
  ).toEqual([]);
  for (const stray of [
    "packages/a/bunfig.toml",
    "packages/a/.oxlintrc.json",
    ".oxlintrc.jsonc",
    "packages/a/oxlint.config.ts",
    ".oxfmtrc.json",
    "packages/a/.oxfmtrc.jsonc",
    "oxfmt.config.ts",
    ".prettierrc",
    "packages/a/.prettierrc.json",
    "prettier.config.js",
    ".prettierignore",
    "packages/a/.eslintignore",
  ]) {
    expect(strayConfigFiles([stray])).toEqual([stray]);
  }
});

test("a manifest with a prettier key is recognised", () => {
  expect(hasPrettierKey({ name: "a", prettier: {} })).toBe(true);
  expect(hasPrettierKey({ name: "a" })).toBe(false);
});

test("[fmt] accepts only the line width and the exclusions", () => {
  const section = { printWidth: 100, ignorePatterns: [] };
  expect(v.is(formatSection, section)).toBe(true);
  expect(v.is(formatSection, { ...section, semi: false })).toBe(false);
  expect(v.is(formatSection, { ...section, printWidth: 200 })).toBe(false);
});

test("files with non-ASCII names are listed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "check-config-"));
  try {
    const init = Bun.spawnSync(["git", "init", "-q"], {
      cwd: dir,
      env: withoutGitEnv(process.env),
    });
    expect(init.exitCode).toBe(0);
    await Bun.write(join(dir, "gói/.prettierrc"), "{}\n");

    expect(strayConfigFiles(repositoryFiles(dir))).toEqual(["gói/.prettierrc"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
