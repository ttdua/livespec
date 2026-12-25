/**
 * Checks `lint/exceptions.json`: every approved exception must still match a
 * suppression comment in production code, so a stale approval cannot linger
 * and later cover different code. `--report` prints the approved list.
 */
import { readFileSync } from "node:fs";
import { coveredCode, readExceptions, suppressionOf } from "./livespec-plugin.ts";

const REGISTRY = process.argv.find((arg) => arg.endsWith(".json")) ?? "lint/exceptions.json";

/** Line comments of `text` with their position; enough for suppression directives. */
function lineComments(text: string) {
  return text.split("\n").flatMap((line, index) => {
    const column = line.indexOf("//");
    if (column < 0) return [];
    const loc = {
      start: { line: index + 1, column },
      end: { line: index + 1, column: line.length },
    };
    return [{ type: "Line", value: line.slice(column + 2), loc }];
  });
}

function stale(): string[] {
  const problems: string[] = [];
  for (const exception of readExceptions(REGISTRY)) {
    let text: string;
    try {
      text = readFileSync(exception.file, "utf8");
    } catch {
      problems.push(`${exception.file}: file not found`);
      continue;
    }
    const lines = text.split("\n");
    const found = lineComments(text).some((comment) => {
      const suppression = suppressionOf(comment);
      return (
        suppression !== undefined &&
        coveredCode(lines, comment) === exception.code &&
        suppression.rules.length === exception.rules.length &&
        suppression.rules.every((rule) => exception.rules.includes(rule))
      );
    });
    if (!found)
      problems.push(
        `${exception.file}: no suppression of ${exception.rules.join(", ")} above \`${exception.code}\``,
      );
  }
  return problems;
}

if (process.argv.includes("--report")) {
  const raw: unknown = JSON.parse(readFileSync(REGISTRY, "utf8"));
  process.stdout.write(`${JSON.stringify(raw, null, 2)}\n`);
}
const problems = stale();
for (const problem of problems) process.stderr.write(`stale exception: ${problem}\n`);
process.exitCode = problems.length === 0 ? 0 : 1;
