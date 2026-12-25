import { basename } from "node:path";
import * as v from "valibot";
import type { Project } from "./project.ts";
import type { Finding } from "./registry.ts";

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
const ROOT_ONLY = "the root configuration is the only one";
const PRINT_WIDTH = 100;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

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
  const name = basename(file);
  return CONFIG_NAMES.has(name) || CONFIG_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/** Whether a manifest configures Prettier, which `bun fmt` reads. */
function hasPrettierKey(file: string, project: Project): boolean {
  if (basename(file) !== "package.json") return false;
  const manifest: unknown = JSON.parse(project.read(file));
  return isRecord(manifest) && "prettier" in manifest;
}

/**
 * Findings for configuration outside the two root files, which `bun lint` or `bun fmt` would
 * read: stray configuration files, a `prettier` key in a `package.json`, and tracked files that
 * git ignores, because both tools skip them.
 */
export function strayConfigFindings(project: Project): readonly Finding[] {
  const strays = project.files
    .filter(isStrayConfig)
    .map((file): Finding => ({ file, content: file, refusal: ROOT_ONLY }));
  const prettier = project.files
    .filter((file) => hasPrettierKey(file, project))
    .map((file): Finding => ({ file, content: "prettier", refusal: "bun fmt reads it" }));
  const ignored = project.gitIgnored.map((file): Finding => ({
    file,
    content: file,
    refusal: "bun lint and bun fmt skip a file that git ignores",
  }));
  return [...strays, ...prettier, ...ignored];
}
