import { afterAll, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupTemp, makeTemp } from "../../../packages/repo-git/tests/support/temp.ts";
import { openProject } from "../../../scripts/lint/exceptions/project.ts";
import { temporaryProject } from "./support.ts";

afterAll(() => {
  cleanupTemp();
});

const CONFIG = JSON.stringify({
  ignorePatterns: ["vendor/**"],
  settings: { livespec: { testFiles: ["tests/**"] } },
});

test("production is the source files that are not test code, vendored code or Go tests", async () => {
  const root = await temporaryProject(
    {
      ".oxlintrc.json": CONFIG,
      ".gitignore": "src/a.ts\n",
      "src/a.ts": "",
      "src/ü b.svelte": "",
      "src/gone.ts": "",
      "src/new.ts": "",
      "x.css": "",
      "p.htm": "",
      "s.scss": "",
      "l.less": "",
      "m.go": "",
      "m_test.go": "",
      "tests/t.ts": "",
      "tests/tsconfig.json": "{}",
      "vendor/v.ts": "",
      "notes.md": "",
    },
    { untracked: ["src/new.ts"] },
  );
  rmSync(join(root, "src/gone.ts"));
  const project = openProject(root);
  expect(project.production).toEqual([
    "l.less",
    "m.go",
    "p.htm",
    "s.scss",
    "src/a.ts",
    "src/new.ts",
    "src/ü b.svelte",
    "x.css",
  ]);
  expect(project.files).not.toContain("src/gone.ts");
  expect(project.read("src/ü b.svelte")).toBe("");
});

test("gitIgnored lists tracked files that match an ignore pattern", async () => {
  const root = await temporaryProject({
    ".oxlintrc.json": CONFIG,
    ".gitignore": "src/a.ts\n",
    "src/a.ts": "",
  });
  expect(openProject(root).gitIgnored).toEqual(["src/a.ts"]);
});

test("isExempt covers test folders and ignore patterns, whatever the extension", async () => {
  const root = await temporaryProject({ ".oxlintrc.json": CONFIG, "src/a.ts": "" });
  const project = openProject(root);
  expect(project.isExempt("tests/tsconfig.json")).toBe(true);
  expect(project.isExempt("vendor/v.ts")).toBe(true);
  expect(project.isExempt("src/a.ts")).toBe(false);
});

test("openProject ignores a git hook environment", async () => {
  const root = await temporaryProject({ "src/a.ts": "" });
  const before = process.env["GIT_DIR"];
  process.env["GIT_DIR"] = join(makeTemp("hook-"), "missing");
  try {
    expect(openProject(root).production).toEqual(["src/a.ts"]);
  } finally {
    if (before === undefined) delete process.env["GIT_DIR"];
    else process.env["GIT_DIR"] = before;
  }
});

test("openProject throws git's message outside a repository", () => {
  const root = makeTemp("plain-");
  writeFileSync(join(root, ".oxlintrc.json"), CONFIG);
  expect(() => openProject(root)).toThrow("git ls-files failed");
});

test("openProject names .oxlintrc.json when it is malformed", async () => {
  const root = await temporaryProject({ ".oxlintrc.json": "{" });
  expect(() => openProject(root)).toThrow(`${root}/.oxlintrc.json: SyntaxError`);
});
