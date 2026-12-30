import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { ROOT, packageJson, readJson } from "./helpers.ts";

const PACKAGE = resolve(ROOT, "packages/durable-docs");
const IMPORT = /^\s*(?:import|export)\b[^;]*?["'](\.{1,2}\/[^"']+)["']/gm;

const PACKAGE_IMPORT = /^\s*(?:import|export)\b(?:[^;"']*?\bfrom\s+|\s*)["']([^."'][^"']*)["']/gm;

const sourceOf = (path: string): Promise<string> => Bun.file(path).text();

async function reachableFrom(entry: string): Promise<readonly string[]> {
  const seen = new Set<string>();
  const queue = [resolve(PACKAGE, entry)];
  for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
    if (seen.has(path) || !existsSync(path)) continue;
    seen.add(path);
    for (const [, target] of (await sourceOf(path)).matchAll(IMPORT)) {
      queue.push(resolve(dirname(path), target ?? ""));
    }
  }
  return [...seen];
}

describe("@livespec/durable-docs entries", () => {
  test("root, references, server and testing entries are importable", async () => {
    const root = await import("@livespec/durable-docs");
    expect(typeof root.createDurableDocs).toBe("function");
    expect(typeof root.docItemTitle).toBe("function");
    const references = await import("@livespec/durable-docs/references");
    expect(typeof references.documentReferenceId).toBe("function");
    const server = await import("@livespec/durable-docs/server");
    expect(server.docItemSource.name).toBe("durable-docs");
    expect(typeof server.scenarioReferenceId).toBe("function");
    const testing = await import("@livespec/durable-docs/testing");
    expect(typeof testing.InMemoryDocsRepository).toBe("function");
  });

  test("Entry is storage-free", async () => {
    const files = await reachableFrom("src/content/index.ts");
    const packages = new Set<string>();
    for (const file of files) {
      for (const [, name] of (await sourceOf(file)).matchAll(PACKAGE_IMPORT)) {
        packages.add(name ?? "");
      }
    }
    expect(files.length).toBeGreaterThan(1);
    expect([...packages].toSorted()).toEqual(["@livespec/contracts", "valibot"]);
  });

  test("runtime dependencies are the five allowed", async () => {
    const pkg = await readJson("packages/durable-docs/package.json", packageJson);
    expect(Object.keys(pkg.dependencies ?? {}).toSorted()).toEqual([
      "@livespec/contracts",
      "@livespec/references",
      "@livespec/store",
      "kysely",
      "valibot",
    ]);
  });

  test("the references entry has no runtime import", async () => {
    const source = await sourceOf(resolve(PACKAGE, "src/references/index.ts"));
    const imports = source.match(/^\s*(?:import\b|export\b[^;=]*?\bfrom\b).*$/gm) ?? [];
    expect(imports.filter((line) => !/^\s*(?:import|export) type\b/.test(line))).toEqual([]);
  });

  test("the root entry reaches neither node:crypto nor the server entry", async () => {
    const files = await reachableFrom("src/index.ts");
    expect(files.length).toBeGreaterThan(1);
    const wrong: string[] = [];
    for (const file of files) {
      const path = relative(PACKAGE, file);
      if (path.startsWith("src/server/") || (await sourceOf(file)).includes("node:crypto")) {
        wrong.push(path);
      }
    }
    expect(wrong).toEqual([]);
  });
});
