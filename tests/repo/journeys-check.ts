import { Glob } from "bun";
import { resolve } from "node:path";
import { judgedAgentCalls } from "./native-actions";

const SEED_ALLOWED = new Set([
  "seedProject",
  "seedProjects",
  "seedSpecs",
  "seedUsage",
  "seedSettings",
  "seedFailedEffect",
  "seedBoard",
  "seedWaitingRequest",
  "seedRequest",
  "seedChat",
  "seedTimeline",
  "resetFixture",
  "seedAccounts",
  "seedConnection",
  "seedRepositories",
  "seedClone",
  "releaseClone",
  "seedOrchestratorModel",
  "seedEnvironment",
  "seedPools",
]);
const TITLE = /\btest\(\s*(["'`])((?:\\.|(?!\1).)*)\1/g;

/**
 * The texts a Svelte component shows as a whole element content and that end in `…`, which is how
 * the app writes a pending placeholder. Limit: a text built by an expression is not read, whether it
 * is a button label while its form is pending or a page load placeholder such as the `Searching…` of
 * `MentionPicker.svelte`.
 */
export function placeholderTexts(component: string): string[] {
  const markup = component.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/g, "");
  return [...markup.matchAll(/>\s*([^<>{}]*…)\s*(?=<)/g)].flatMap((m) => m[1]?.trim() ?? []);
}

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

/** Every `spec.md` under `specsDir`, keyed per spec; a pair shared by two specs is a problem. */
export async function loadScenarios(
  specsDir: string,
): Promise<{ scenarios: Set<string>; problems: string[] }> {
  const scenarios = new Set<string>();
  const owner = new Map<string, string>();
  const problems: string[] = [];
  const paths = [...new Glob("*/spec.md").scanSync({ cwd: specsDir })].toSorted();
  for (const path of paths) {
    const spec = path.split("/")[0] ?? path;
    const pairs = parseScenarios(await Bun.file(resolve(specsDir, path)).text());
    for (const pair of pairs) {
      const first = owner.get(pair);
      if (first !== undefined) problems.push(`duplicate "${pair}" in specs ${first} and ${spec}`);
      else owner.set(pair, spec);
      scenarios.add(pair);
    }
  }
  return { scenarios, problems };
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
    if (judgedAgentCalls(path, text).length > 0)
      problems.push(`${path}: uses agent.assert/waitFor/extract`);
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
