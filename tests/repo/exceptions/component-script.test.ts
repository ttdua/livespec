import { afterAll, expect, test } from "bun:test";
import { cleanupTemp } from "../../../packages/repo-git/tests/support/temp.ts";
import { componentScriptFindings } from "../../../scripts/lint/exceptions/component-script.ts";
import { openProject } from "../../../scripts/lint/exceptions/project.ts";
import { ROOT } from "../helpers.ts";
import { temporaryProject } from "./support.ts";

afterAll(() => {
  cleanupTemp();
});

const FILE = "apps/web/src/a.svelte";
const SKIPS = "bun fmt skips this script block";

async function findingsOf(source: string, file = FILE) {
  const root = await temporaryProject({ [file]: source });
  return componentScriptFindings(openProject(root));
}

test.each([
  ['<script type="text/foo">', '<script type="text/foo">'],
  ['<script lang="coffee">', '<script lang="coffee">'],
  ["<script lang='js'>", "<script lang='js'>"],
  ["<script lang=js>", "<script lang=js>"],
  ['<SCRIPT LANG="CoffEE">', '<SCRIPT LANG="CoffEE">'],
  ['<script lang="TS">', '<script lang="TS">'],
  ['<script lang="">', '<script lang="">'],
  ['<script lang="ts" TYPE="module">', '<script lang="ts" TYPE="module">'],
  ['<script lang="ts" lang="coffee">', '<script lang="ts" lang="coffee">'],
  ['<script\n\ttype = "a>b"\n  module\n>', '<script type = "a>b" module >'],
  ['<script generics="T extends A<B>" lang="x">', '<script generics="T extends A<B>" lang="x">'],
  ["<script {lang}>", "<script {lang}>"],
  ['<script lang="ts>', '<script lang="ts>'],
])("refuses %j", async (tag, content) => {
  expect(await findingsOf(`<p>a</p>\n${tag}\n  const a = 1;\n</script>\n`)).toEqual([
    { file: FILE, line: 2, content, refusal: SKIPS },
  ]);
});

test.each([
  "<script>",
  '<script lang="ts">',
  "<script lang='ts'>",
  "<script lang=ts>",
  '<script lang="ts" module>',
  '<script module lang="ts">',
  '<script lang="ts" generics="T extends Array<string>">',
  "<scripts type='x'>",
])("accepts %j", async (tag) => {
  expect(await findingsOf(`${tag}\n  const a = 1;\n</script>\n`)).toEqual([]);
});

test("only production components are read", async () => {
  const source = '<script lang="coffee"></script>\n';
  expect(await findingsOf(source, "tests/a.svelte")).toEqual([]);
  expect(await findingsOf(source, "apps/web/src/a.html")).toEqual([]);
});

test("the repository has no script block that bun fmt skips", () => {
  expect(componentScriptFindings(openProject(ROOT))).toEqual([]);
});
