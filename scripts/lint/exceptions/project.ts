import { existsSync, readFileSync } from "node:fs";
import { basename, extname, join, matchesGlob } from "node:path";
import * as v from "valibot";

/** The repository as the exception checks see it. */
export type Project = {
  readonly root: string;
  /** Tracked and untracked files that exist on disk, relative to `root`, sorted. */
  readonly files: readonly string[];
  /** Files that count as production code, sorted. */
  readonly production: readonly string[];
  /** Tracked files that an ignore rule matches, sorted. */
  readonly gitIgnored: readonly string[];
  /** True for test folders and lint ignore patterns, whatever the file extension. */
  isExempt(file: string): boolean;
  /** Content of a file relative to `root`, decoded as UTF-8. */
  read(file: string): string;
};

/** File extensions, in lower case, of the files that can be production code. */
export const SOURCE_EXTENSIONS: readonly string[] = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".svelte",
  ".css",
  ".html",
  ".htm",
  ".scss",
  ".less",
  ".go",
  ".rs",
];

const lintConfig = v.object({
  ignorePatterns: v.optional(v.array(v.string()), []),
  settings: v.optional(
    v.object({
      livespec: v.optional(v.object({ testFiles: v.optional(v.array(v.string()), []) }), {}),
    }),
    {},
  ),
});

/** Environment without `GIT_*` keys, so a git hook cannot redirect the repository read. */
function gitEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !key.startsWith("GIT_")) env[key] = value;
  }
  return env;
}

function git(root: string, args: readonly string[]): string[] {
  const proc = Bun.spawnSync(["git", ...args], { cwd: root, env: gitEnv() });
  if (proc.exitCode !== 0)
    throw new Error(`git ${args[0]} failed in ${root}: ${proc.stderr.toString().trim()}`);
  return proc.stdout
    .toString()
    .split("\0")
    .filter((entry) => entry !== "");
}

/** Runs `parse` on `content`; throws an `Error` that starts with `name` when it refuses. */
function parseNamed(name: string, content: string, parse: (text: string) => unknown): unknown {
  try {
    return parse(content);
  } catch (error) {
    throw new Error(`${name}: ${String(error)}`, { cause: error });
  }
}

/**
 * Opens the git repository at `root` and reads its lint configuration. Throws with git's
 * message when git fails; the `GIT_*` environment of a hook is ignored.
 */
export function openProject(root: string): Project {
  const configFile = join(root, ".oxlintrc.json");
  const raw = parseNamed(configFile, readFileSync(configFile, "utf8"), (text) => JSON.parse(text));
  const parsed = v.safeParse(lintConfig, raw);
  if (!parsed.success) throw new Error(`${root}/.oxlintrc.json: ${v.summarize(parsed.issues)}`);
  const testFiles = parsed.output.settings.livespec.testFiles;
  const ignorePatterns = parsed.output.ignorePatterns;

  const files = [
    ...new Set(git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"])),
  ]
    .filter((file) => existsSync(join(root, file)))
    .toSorted();
  const gitIgnored = git(root, [
    "ls-files",
    "-z",
    "--cached",
    "--ignored",
    "--exclude-standard",
  ]).toSorted();

  const isExempt = (file: string): boolean =>
    [...testFiles, ...ignorePatterns].some((glob) => matchesGlob(file, glob));
  const production = files
    .filter(
      (file) =>
        SOURCE_EXTENSIONS.includes(extname(file)) && !file.endsWith("_test.go") && !isExempt(file),
    )
    .toSorted();

  return {
    root,
    files,
    production,
    gitIgnored,
    isExempt,
    read: (file) => readFileSync(join(root, file), "utf8"),
  };
}

/** The base name of `file` in lower case, which configuration and manifest names are matched by. */
export const nameOf = (file: string): string => basename(file).toLowerCase();

/**
 * Parses the content of `file` with `parse`; throws an `Error` that starts with the file name
 * when the parser refuses the content.
 */
export function parseConfig(
  project: Project,
  file: string,
  parse: (text: string) => unknown,
): unknown {
  return parseNamed(file, project.read(file), parse);
}
