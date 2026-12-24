import { expect, test } from "bun:test";
import { knownRuntimes, type KnownRuntime } from "@livespec/session-pool";
import { ROOT, repoFiles } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const PACKAGE_RUNNERS: readonly string[] = ["npx", "bunx", "pnpx"];

/** The commands and package names that launch a runtime; a runner's own name is not one. */
function runtimeWords(runtimes: readonly KnownRuntime[]): string[] {
  return runtimes.flatMap(({ command, args }) =>
    PACKAGE_RUNNERS.includes(command)
      ? args.filter((a) => !a.startsWith("-")).map((a) => a.replace(/(?<=.)@[^/@]*$/, ""))
      : [command],
  );
}

function findRuntimeLiterals(files: readonly SourceFile[], words: readonly string[]): string[] {
  return files.flatMap(({ path, text }) =>
    words.filter((word) => text.includes(word)).map((word) => `${path}: holds ${word}`),
  );
}

const WORDS = runtimeWords(knownRuntimes());

test("the words are the commands and packages of the known runtimes, without versions", () => {
  expect(WORDS).toContain("pi-acp");
  expect(WORDS).toContain("@agentclientprotocol/claude-agent-acp");
  expect(WORDS).not.toContain("npx");
});

test("a runtime command in a module is reported", () => {
  const file = { path: "x.ts", text: 'const command = "pi-acp";' };
  expect(findRuntimeLiterals([file], WORDS)).toContain("x.ts: holds pi-acp");
});

test("the settings feature holds no runtime command of its own", async () => {
  const paths = await repoFiles(["apps/web/src/lib/features/settings/**/*.{ts,svelte}"]);
  const files = await Promise.all(
    paths.map(async (path) => ({ path, text: await Bun.file(`${ROOT}/${path}`).text() })),
  );
  expect(findRuntimeLiterals(files, WORDS)).toEqual([]);
});
