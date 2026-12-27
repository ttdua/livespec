import { basename } from "node:path";
import { parseConfig, type Project } from "./project.ts";
import { isRecord, type Finding } from "./registry.ts";
import type { StrictLevel } from "./strict-level.ts";

const CLIPPY_FILE = "clippy.toml";
const WEB_CONFIG = /^apps\/web\/(?:vite|svelte)\.config\.[^/]+$/iu;
const SVELTE_FILTERS: readonly string[] = ["warningFilter", "onwarn"];
const STRICT_LEVELS: readonly unknown[] = ["warn", "deny", "forbid"];
const FURTHER_CONFIGS: ReadonlySet<string> = new Set([
  "clippy.toml",
  ".clippy.toml",
  "rustfmt.toml",
  ".rustfmt.toml",
  ".golangci.yml",
  ".golangci.yaml",
  ".golangci.toml",
  ".golangci.json",
]);
const CARGO_CONFIG = /(?:^|\/)\.cargo\/config(?:\.toml)?$/iu;

const nameOf = (file: string): string => basename(file).toLowerCase();

const readToml = (project: Project, file: string): unknown =>
  parseConfig(project, file, (text) => Bun.TOML.parse(text));

function clippyFindings(project: Project, level: StrictLevel["clippy"]): readonly Finding[] {
  const parsed = project.files.includes(CLIPPY_FILE) ? readToml(project, CLIPPY_FILE) : {};
  const settings = isRecord(parsed) ? parsed : {};
  const unmet = Object.entries(level)
    .filter(([key, required]) => !Bun.deepEquals(settings[key], required, true))
    .map(([key]) => key);
  const unknown = Object.keys(settings).filter((key) => !Object.hasOwn(level, key));
  return [...unmet, ...unknown].map((key) => {
    const value = settings[key];
    const shown = value === undefined ? "missing" : JSON.stringify(value);
    return { file: CLIPPY_FILE, content: `${key}: ${shown}` };
  });
}

/** Whether a lint entry is a level that reports, alone or with nothing but a priority. */
function isStrictLint(setting: unknown): boolean {
  if (!isRecord(setting)) return STRICT_LEVELS.includes(setting);
  const onlyKnown = Object.keys(setting).every((key) => key === "level" || key === "priority");
  return onlyKnown && STRICT_LEVELS.includes(setting["level"]);
}

function describeLint(setting: unknown): string {
  const level = isRecord(setting) ? setting["level"] : setting;
  return level === "allow" ? level : JSON.stringify(setting);
}

function toolLintFindings(label: string, tool: string, lints: unknown): readonly string[] {
  if (tool === "workspace" && lints === true) return [];
  if (!isRecord(lints)) return [`${label}.${tool}: ${JSON.stringify(lints)}`];
  return Object.entries(lints)
    .filter(([, setting]) => !isStrictLint(setting))
    .map(([name, setting]) => `${label}.${tool}.${name}: ${describeLint(setting)}`);
}

function lintTableFindings(label: string, table: unknown): readonly string[] {
  if (table === undefined) return [];
  if (!isRecord(table)) return [`${label}: ${JSON.stringify(table)}`];
  return Object.entries(table).flatMap(([tool, lints]) => toolLintFindings(label, tool, lints));
}

function manifestFindings(project: Project, file: string): readonly Finding[] {
  const parsed = readToml(project, file);
  const manifest = isRecord(parsed) ? parsed : {};
  const workspace = manifest["workspace"];
  return [
    ...lintTableFindings("lints", manifest["lints"]),
    ...lintTableFindings("workspace.lints", isRecord(workspace) ? workspace["lints"] : undefined),
  ].map((content) => ({ file, content }));
}

const isFurtherConfig = (file: string): boolean =>
  file !== CLIPPY_FILE && (FURTHER_CONFIGS.has(nameOf(file)) || CARGO_CONFIG.test(file));

const textFinding = (project: Project, file: string): Finding => ({
  file,
  content: project.read(file).replaceAll("\r\n", "\n").trim(),
});

function svelteFilterFindings(project: Project): readonly Finding[] {
  return project.files
    .filter((file) => WEB_CONFIG.test(file))
    .flatMap((file) => {
      const source = project.read(file);
      return SVELTE_FILTERS.filter((word) => source.includes(word)).map((word) => ({
        file,
        content: word,
        refusal: "it hides Svelte warnings",
      }));
    });
}

/**
 * Findings for the tools without a module of their own: the root `clippy.toml` against `clippy`,
 * each lint of any `Cargo.toml` that does not report, the text of every further Clippy, rustfmt,
 * Cargo or golangci configuration, and a refused Svelte warning filter in any Vite or Svelte
 * configuration of the web app. File names are found in any letter case. Throws when a file cannot
 * be parsed.
 */
export function toolConfigFindings(
  project: Project,
  clippy: StrictLevel["clippy"],
): readonly Finding[] {
  return [
    ...clippyFindings(project, clippy),
    ...project.files
      .filter((file) => nameOf(file) === "cargo.toml")
      .flatMap((file) => manifestFindings(project, file)),
    ...project.files.filter(isFurtherConfig).map((file) => textFinding(project, file)),
    ...svelteFilterFindings(project),
  ];
}
