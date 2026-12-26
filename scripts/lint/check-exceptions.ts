/**
 * `check-exceptions.ts [root]`, default the working directory: compares every exception to a
 * check in the repository at `root` with `lint/exceptions.json`. Writes one problem per line to
 * stderr, with line breaks of a content written as `\n`, and exits 1 when there is any. A
 * registry with an invalid entry reports only its invalid entries.
 */
import { kinds } from "./exceptions/kinds.ts";
import { openProject, parseConfig } from "./exceptions/project.ts";
import { compare, parseEntries } from "./exceptions/registry.ts";

function problemsOf(root: string): readonly string[] {
  const project = openProject(root);
  const raw = parseConfig(project, "lint/exceptions.json", (text) => JSON.parse(text));
  const names = kinds.map((kind) => kind.name);
  const { entries, problems } = parseEntries(raw, names);
  if (problems.length > 0) return problems;
  const findings = new Map(kinds.map((kind) => [kind.name, kind.findings(project)]));
  return compare(findings, entries);
}

const problems = problemsOf(process.argv[2] ?? process.cwd());
for (const problem of problems) process.stderr.write(`${problem.replaceAll("\n", "\\n")}\n`);
process.exitCode = problems.length === 0 ? 0 : 1;
