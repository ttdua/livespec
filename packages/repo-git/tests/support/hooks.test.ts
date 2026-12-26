import { afterEach, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { installFailingHook, installMarkingHooks, redirectMarkingHooks } from "./hooks.ts";
import { cleanupTemp, makeTemp } from "./temp.ts";

afterEach(cleanupTemp);

const start = (hook: string) => Bun.spawnSync([hook]).exitCode;

test("a marking hook adds its own name to the mark, also after a redirect", () => {
  const root = makeTemp();
  const folder = join(root, "project hooks é");
  const [first, second] = [join(root, "first"), join(root, "second")];
  installMarkingHooks(folder, first, ["pre-commit", "post-merge"]);
  expect(start(join(folder, "pre-commit"))).toBe(0);
  redirectMarkingHooks(folder, second);
  expect(start(join(folder, "post-merge"))).toBe(0);
  expect(readFileSync(first, "utf8")).toBe("pre-commit\n");
  expect(readFileSync(second, "utf8")).toBe("post-merge\n");
});

test("a hook without its mark file fails, and so does a failing hook", () => {
  const folder = makeTemp();
  installMarkingHooks(folder, join(folder, "ran"), ["pre-commit"]);
  rmSync(join(folder, ".mark"));
  installFailingHook(folder, "commit-msg");
  expect(start(join(folder, "pre-commit"))).not.toBe(0);
  expect(start(join(folder, "commit-msg"))).toBe(1);
});
