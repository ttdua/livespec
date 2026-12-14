import { Glob } from "bun";
import { resolve } from "node:path";

const FORBIDDEN_AGENT = /\bagent\s*\.\s*(assert|waitFor|extract)\b/;
const SEED_ALLOWED = new Set(["seedProject", "seedUsage", "seedSettings", "resetFixture"]);
const TITLE = /\btest\(\s*(["'`])((?:\\.|(?!\1).)*)\1/g;

/** `Requirement / Scenario` pairs of a living spec. */
export function parseScenarios(specText: string): Set<string> {
  const pairs = new Set<string>();
  let requirement: string | undefined;
  for (const line of specText.split("\n")) {
    const req = /^###\s+Requirement:\s*(.+?)\s*$/.exec(line);
    if (req) requirement = req[1];
    const sc = /^####\s+Scenario:\s*(.+?)\s*$/.exec(line);
    if (sc && requirement !== undefined) pairs.add(`${requirement} / ${sc[1]}`);
  }
  return pairs;
}

/** Scenarios of every living spec plus the delta specs of active (non-archived) changes. */
export async function collectScenarios(root: string): Promise<Set<string>> {
  const all = new Set<string>();
  const patterns = ["openspec/specs/*/spec.md", "openspec/changes/*/specs/*/spec.md"];
  for (const pattern of patterns) {
    for await (const path of new Glob(pattern).scan({ cwd: root })) {
      if (path.startsWith("openspec/changes/archive/")) continue;
      for (const pair of parseScenarios(await Bun.file(resolve(root, path)).text())) all.add(pair);
    }
  }
  return all;
}

/** Violations found in the journey files under `dir` against the living `scenarios`. */
export async function checkJourneys(dir: string, scenarios: Set<string>): Promise<string[]> {
  const problems: string[] = [];
  const seen = new Map<string, string>();
  for await (const path of new Glob("**/*.ts").scan({ cwd: dir })) {
    const text = await Bun.file(resolve(dir, path)).text();
    if (FORBIDDEN_AGENT.test(text)) problems.push(`${path}: uses agent.assert/waitFor/extract`);
    if (path === "support/seed.ts") problems.push(...checkSeed(text));
    if (!path.endsWith(".journey.ts")) continue;
    for (const match of text.matchAll(TITLE)) {
      const title = match[2];
      if (title === undefined) continue;
      if (!scenarios.has(title)) problems.push(`${path}: unknown scenario "${title}"`);
      const first = seen.get(title);
      if (first !== undefined) problems.push(`${path}: duplicate "${title}" (also in ${first})`);
      else seen.set(title, path);
    }
  }
  return problems;
}

function checkSeed(text: string): string[] {
  const used = new Set(
    [...text.matchAll(/\.(seed\w*|reset\w*|bump\w*|edit\w*|remove\w*|set\w*|save\w*)\b/g)].flatMap(
      (m) => m[1] ?? [],
    ),
  );
  const fnNames = [...text.matchAll(/\bfn:\s*"(\w+)"/g)].flatMap((m) => m[1] ?? []);
  const callFns = [...text.matchAll(/callFixture(?:<[^>]*>)?\(\s*[^,]+,\s*"(\w+)"/g)].flatMap(
    (m) => m[1] ?? [],
  );
  return [...new Set([...fnNames, ...callFns, ...used])]
    .filter((name) => !SEED_ALLOWED.has(name))
    .map((name) => `support/seed.ts: references fixture function ${name}`);
}
