import { componentScriptFindings } from "./component-script.ts";
import { directiveFindings } from "./directives.ts";
import { formatConfigFindings, strayConfigFindings } from "./format-config.ts";
import { lintConfigFindings } from "./lint-config.ts";
import { parseConfig, type Project } from "./project.ts";
import type { Finding, Kind } from "./registry.ts";
import { rustFindings } from "./rust.ts";
import { readStrictLevel } from "./strict-level.ts";
import { toolConfigFindings } from "./tool-config.ts";
import { typecheckProjectFindings } from "./typecheck-config.ts";

function suppressionFindings(project: Project): readonly Finding[] {
  const directives = project.production
    .filter((file) => !file.endsWith(".rs"))
    .flatMap((file) => directiveFindings(file, project.read(file)));
  return [...directives, ...componentScriptFindings(project), ...rustFindings(project)];
}

function configurationFindings(project: Project): readonly Finding[] {
  const level = readStrictLevel(project);
  const lint = parseConfig(project, ".oxlintrc.json", (text) => JSON.parse(text));
  const bunfig = project.files.includes("bunfig.toml")
    ? parseConfig(project, "bunfig.toml", (text) => Bun.TOML.parse(text))
    : {};
  return [
    ...lintConfigFindings(lint, level.lint),
    ...formatConfigFindings(bunfig),
    ...strayConfigFindings(project),
    ...typecheckProjectFindings(project, level.typecheck),
    ...toolConfigFindings(project, level.clippy),
  ];
}

/** Every kind of exception that `lint/exceptions.json` can approve. */
export const kinds: readonly Kind[] = [
  { name: "suppression", findings: suppressionFindings },
  { name: "configuration", findings: configurationFindings },
];
