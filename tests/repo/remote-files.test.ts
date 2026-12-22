import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { ROOT, packageJson, readJsonFile, repoFiles, stripComments } from "./helpers";

export type Violation = { file: string; rule: "location" | "export" | "import"; message: string };

const SRC = "apps/web/src";
const LOCATION = new RegExp(`^${SRC}/(routes/|lib/features/[^/]+/remote/)`);
const REMOTE_CALL =
  /^export\s+const\s+\w+\s*=\s*(?:query|form|command|prerender)(?:\.(?:batch|live))?\s*[(<]/;
const STATIC_IMPORT = [
  /\b(?:import|export)\s+(?!type\b)[^;"'`]*?\bfrom\s*["']([^"']+)["']/g,
  /\bimport\s*["']([^"']+)["']/g,
];
const EXTENSIONS = ["", ".ts", ".svelte", ".js", "/index.ts", "/index.svelte", "/index.js"];

type Aliases = Map<string, string[]>;

async function loadAliases(root: string): Promise<Aliases> {
  const aliases: Aliases = new Map();
  const add = (key: string, target: string) =>
    aliases.set(key, [...(aliases.get(key) ?? []), resolve(root, "apps/web", target)]);
  const pkgPath = join(root, "apps/web/package.json");
  if (existsSync(pkgPath)) {
    const pkg = await readJsonFile(pkgPath, packageJson);
    for (const [key, target] of Object.entries(pkg.imports ?? {})) add(key, target);
  }
  add("$lib", "./src/lib/index.ts");
  add("$lib/*", "./src/lib/*");
  const vitePath = join(root, "apps/web/vite.config.ts");
  if (existsSync(vitePath)) {
    const text = await Bun.file(vitePath).text();
    for (const m of text.matchAll(/"(#dev-[\w-]+)":\s*fileURLToPath\(new URL\("([^"]+)"/g)) {
      if (m[1] !== undefined && m[2] !== undefined) add(m[1], m[2]);
    }
  }
  return aliases;
}

function aliasTargets(spec: string, aliases: Aliases): string[] {
  const exact = aliases.get(spec);
  if (exact) return exact;
  for (const [key, targets] of aliases) {
    if (!key.endsWith("/*") || !spec.startsWith(key.slice(0, -1))) continue;
    const rest = spec.slice(key.length - 1);
    return targets.map((target) => target.replace("*", rest));
  }
  return [];
}

/** Every file a specifier can mean: a dev alias maps to both its build and its serve target. */
function resolveImport(spec: string, from: string, aliases: Aliases): string[] {
  const bases = spec.startsWith(".") ? [resolve(dirname(from), spec)] : aliasTargets(spec, aliases);
  return bases.flatMap((base) => {
    const hit = EXTENSIONS.map((ext) => base + ext).find(
      (path) => /\.(ts|js|svelte)$/.test(path) && existsSync(path),
    );
    return hit === undefined ? [] : [hit];
  });
}

function staticSpecifiers(text: string): string[] {
  const code = stripComments(text);
  return STATIC_IMPORT.flatMap((re) => [...code.matchAll(re)].flatMap((m) => m[1] ?? []));
}

async function reachableFiles(root: string, aliases: Aliases): Promise<Set<string>> {
  const src = join(root, SRC);
  const roots = [
    ...new Bun.Glob("routes/**/+*").scanSync({ cwd: src, onlyFiles: true }),
    "hooks.server.ts",
    "hooks.client.ts",
  ]
    .map((p) => join(src, p))
    .filter((p) => existsSync(p));
  const seen = new Set(roots);
  const queue = [...roots];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    const text = await Bun.file(file).text();
    for (const spec of staticSpecifiers(text)) {
      for (const target of resolveImport(spec, file, aliases)) {
        if (seen.has(target)) continue;
        seen.add(target);
        queue.push(target);
      }
    }
  }
  return seen;
}

function exportViolations(rel: string, text: string): Violation[] {
  const violations: Violation[] = [];
  for (const line of stripComments(text).split("\n")) {
    if (!/^export\b/.test(line) || /^export\s+(type|interface)\b/.test(line)) continue;
    if (REMOTE_CALL.test(line)) continue;
    violations.push({
      file: rel,
      rule: "export",
      message: `${rel}: export rule: only query, query.batch, query.live, form, command and prerender may be exported, found \`${line.trim()}\``,
    });
  }
  return violations;
}

export async function checkRemoteFiles(root: string): Promise<Violation[]> {
  const aliases = await loadAliases(root);
  const files = [...new Bun.Glob(`${SRC}/**/*.remote.ts`).scanSync({ cwd: root })].toSorted();
  const reachable = await reachableFiles(root, aliases);
  const violations: Violation[] = [];
  for (const rel of files) {
    if (!LOCATION.test(rel)) {
      violations.push({
        file: rel,
        rule: "location",
        message: `${rel}: location rule: must be under src/lib/features/<feature>/remote/ or src/routes/`,
      });
    }
    violations.push(...exportViolations(rel, await Bun.file(join(root, rel)).text()));
    if (!reachable.has(resolve(root, rel))) {
      violations.push({
        file: rel,
        rule: "import",
        message: `${rel}: import rule: no +* route file or hook imports it statically`,
      });
    }
  }
  return violations;
}

const fixture = (name: string) => resolve(import.meta.dir, "fixtures/remote-files", name);
const summary = (vs: Violation[]) => vs.map((v) => `${v.rule}:${relative(SRC, v.file)}`);

test("conforming remote files pass", async () => {
  expect(await checkRemoteFiles(fixture("ok"))).toEqual([]);
});

test("remote file in the wrong folder fails with the location rule", async () => {
  const vs = await checkRemoteFiles(fixture("wrong-folder"));
  expect(summary(vs)).toEqual(["location:lib/server/stray.remote.ts"]);
  expect(vs[0]?.message).toContain("stray.remote.ts");
  expect(vs[0]?.message).toContain("location rule");
});

test("remote file with non-remote exports fails with the export rule", async () => {
  const vs = await checkRemoteFiles(fixture("bad-export"));
  expect(vs.map((v) => v.rule)).toEqual(["export", "export", "export"]);
  const messages = vs.map((v) => v.message).join("\n");
  expect(messages).toContain("export rule");
  expect(messages).toContain("export const limit");
  expect(messages).toContain("export function plain");
  expect(messages).toContain("export { helper } from");
  expect(messages).toContain("bad.remote.ts");
});

test("unimported remote file fails with the import rule", async () => {
  const vs = await checkRemoteFiles(fixture("unimported"));
  expect(summary(vs)).toEqual(["import:routes/lonely.remote.ts"]);
  expect(vs[0]?.message).toContain("lonely.remote.ts");
});

test("a dynamic import does not count", async () => {
  const vs = await checkRemoteFiles(fixture("dynamic-import"));
  expect(summary(vs)).toEqual(["import:routes/late.remote.ts"]);
});

test("reaching a remote file through aliases, a barrel and .svelte passes", async () => {
  expect(await checkRemoteFiles(fixture("alias-and-barrel-ok"))).toEqual([]);
});

test("the real tree follows the remote file conventions", async () => {
  expect((await repoFiles(["apps/web/src/**/*.remote.ts"])).length).toBeGreaterThan(0);
  const vs = await checkRemoteFiles(ROOT);
  expect(vs.map((v) => v.message)).toEqual([]);
});
