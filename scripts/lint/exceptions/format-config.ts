import { basename, extname } from "node:path";
import * as v from "valibot";
import { parseConfig, SOURCE_EXTENSIONS, type Project } from "./project.ts";
import { isRecord, type Finding } from "./registry.ts";

const ALLOWED_CONFIGS: ReadonlySet<string> = new Set(["bunfig.toml", ".oxlintrc.json"]);
const CONFIG_NAMES: ReadonlySet<string> = new Set([
  "bunfig.toml",
  ".eslintignore",
  ".prettierignore",
]);
const CONFIG_PREFIXES: readonly string[] = [
  ".oxlintrc",
  ".oxfmtrc",
  "oxlint.config.",
  "oxfmt.config.",
  ".prettierrc",
  "prettier.config.",
];
/** Manifest files of other package managers that `bun fmt` reads a `prettier` key from. */
const FOREIGN_MANIFEST = "package.yaml";
const ROOT_ONLY = "the root configuration is the only one";
const PRINT_WIDTH = 100;
const SKIPPED_NAME = /[._-]min\./;

const formatPatterns = v.array(v.string());

/**
 * Findings for `bunfig.toml`: a `[lint]` section is refused because it overrides
 * `.oxlintrc.json`; each `[fmt]` exclusion pattern and each `[fmt]` setting other than the line
 * width is looser than the strict level.
 */
export function formatConfigFindings(bunfig: unknown): readonly Finding[] {
  const file = "bunfig.toml";
  if (!isRecord(bunfig))
    return [{ file, content: JSON.stringify(bunfig), refusal: "it is not a TOML table" }];
  const topLevel = Object.entries(bunfig).flatMap(([key, value]): readonly Finding[] => {
    if (key === "fmt" || key === "lint") return [];
    return [{ file, content: `${key}: ${JSON.stringify(value)}` }];
  });
  const lint: readonly Finding[] =
    "lint" in bunfig ? [{ file, content: "lint", refusal: "it overrides .oxlintrc.json" }] : [];
  const rawFmt = bunfig["fmt"];
  const fmt = rawFmt === undefined ? {} : isRecord(rawFmt) ? rawFmt : undefined;
  const malformed: readonly Finding[] =
    fmt === undefined ? [{ file, content: `fmt: ${JSON.stringify(rawFmt)}` }] : [];
  const settings = Object.entries(fmt ?? {}).flatMap(([key, value]): readonly Finding[] => {
    if (key === "ignorePatterns") {
      const patterns = v.safeParse(formatPatterns, value);
      if (!patterns.success)
        return [{ file, content: `fmt.ignorePatterns: ${JSON.stringify(value)}` }];
      return patterns.output.map((pattern) => ({
        file,
        content: `fmt.ignorePatterns: ${pattern}`,
      }));
    }
    if (key === "printWidth" && value === PRINT_WIDTH) return [];
    return [{ file, content: `fmt.${key}: ${JSON.stringify(value)}` }];
  });
  return [...topLevel, ...lint, ...malformed, ...settings];
}

function isStrayConfig(file: string): boolean {
  if (ALLOWED_CONFIGS.has(file)) return false;
  const name = basename(file).toLowerCase();
  return CONFIG_NAMES.has(name) || CONFIG_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/** Whether a manifest configures Prettier, which `bun fmt` reads. */
function hasPrettierKey(file: string, project: Project): boolean {
  if (basename(file).toLowerCase() !== "package.json") return false;
  const manifest = parseConfig(project, file, (text) => JSON.parse(text));
  return isRecord(manifest) && "prettier" in manifest;
}

/** Whether the file has a source extension that is not written in lower case, such as `a.TS`. */
function hasCapitalExtension(file: string): boolean {
  const extension = extname(file);
  const lower = extension.toLowerCase();
  return extension !== lower && SOURCE_EXTENSIONS.includes(lower);
}

/** Files that count as production code by folder and that `bun lint` skips by name, sorted. */
function skippedByName(project: Project): readonly string[] {
  const minified = project.production.filter((file) => SKIPPED_NAME.test(basename(file)));
  const capitals = project.files.filter(
    (file) => hasCapitalExtension(file) && !project.isExempt(file),
  );
  return [...minified, ...capitals].toSorted();
}

/**
 * Findings for configuration outside the two root files, which `bun lint` or `bun fmt` would read:
 * stray configuration files, a `prettier` key in a `package.json`, a `package.yaml`, tracked files
 * that git ignores, because both tools skip them, and production files that `bun lint` skips by
 * name. Configuration names are compared without regard to letter case; only the two root files are
 * accepted, in exactly their spelling.
 */
export function strayConfigFindings(project: Project): readonly Finding[] {
  const strays = project.files
    .filter(isStrayConfig)
    .map((file): Finding => ({ file, content: file, refusal: ROOT_ONLY }));
  const prettier = project.files
    .filter((file) => hasPrettierKey(file, project))
    .map((file): Finding => ({ file, content: "prettier", refusal: "bun fmt reads it" }));
  const manifests = project.files
    .filter((file) => basename(file).toLowerCase() === FOREIGN_MANIFEST)
    .map((file): Finding => ({ file, content: file, refusal: "bun fmt reads it" }));
  const ignored = project.gitIgnored.map((file): Finding => ({
    file,
    content: file,
    refusal: "bun lint and bun fmt skip a file that git ignores",
  }));
  const skipped = skippedByName(project).map((file): Finding => ({
    file,
    content: file,
    refusal: "bun lint skips a file with this name",
  }));
  return [...strays, ...prettier, ...manifests, ...ignored, ...skipped];
}
