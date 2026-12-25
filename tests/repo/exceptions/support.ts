import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  gitSync,
  isolatedGitEnv,
  makeTemp,
} from "../../../packages/repo-git/tests/support/temp.ts";

const DEFAULT_CONFIG = JSON.stringify(
  {
    settings: {
      livespec: { testFiles: ["tests/**", "packages/*/tests/**", "crates/*/tests/**"] },
    },
  },
  null,
  2,
);

/** Files written after `git add`, so they stay untracked. */
type TemporaryOptions = { readonly untracked?: readonly string[] };

function write(root: string, file: string, content: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), content);
}

/**
 * Creates a git repository with `files` added (`.oxlintrc.json` defaults to the test folders).
 * Removed by `cleanupTemp` from `packages/repo-git/tests/support/temp.ts`.
 */
export async function temporaryProject(
  files: Readonly<Record<string, string>>,
  options: TemporaryOptions = {},
): Promise<string> {
  const root = makeTemp("exceptions-");
  const env = isolatedGitEnv(makeTemp("exceptions-home-"));
  const all: Readonly<Record<string, string>> = { ".oxlintrc.json": DEFAULT_CONFIG, ...files };
  const untracked = new Set(options.untracked ?? []);
  for (const [file, content] of Object.entries(all)) {
    if (!untracked.has(file)) write(root, file, content);
  }
  gitSync(root, env, "init", "--initial-branch=main");
  gitSync(root, env, "add", "--force", "--all");
  for (const [file, content] of Object.entries(all)) {
    if (untracked.has(file)) write(root, file, content);
  }
  return root;
}
