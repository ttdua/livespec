import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTeaLogins } from "../../src/adapters/tea-config.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "tea-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function file(name: string, text: string): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, text);
  return path;
}

describe("tea config", () => {
  test("entries without name or url are skipped; missing user and token become empty", async () => {
    const p = await file(
      "a.yml",
      `logins:
  - name: work
    url: https://git.example
    user: dana
    token: t1
  - url: https://nameless.example
  - name: nourl
  - name: bare
    url: https://bare.example
`,
    );
    expect(await createTeaLogins([p]).list()).toEqual([
      { name: "work", url: "https://git.example", user: "dana", token: "t1" },
      { name: "bare", url: "https://bare.example", user: "", token: "" },
    ]);
  });

  test("First readable path wins", async () => {
    const p = await file("b.yml", "logins:\n  - name: n\n    url: https://u\n");
    const other = await file("c.yml", "logins:\n  - name: other\n    url: https://o\n");
    const list = await createTeaLogins([join(dir, "missing.yml"), p, other]).list();
    expect(list.map((l) => l.name)).toEqual(["n"]);
  });

  test("Malformed tea config", async () => {
    const p = await file("m.yml", "logins: [ :");
    expect(await createTeaLogins([p]).list()).toEqual([]);
  });

  test("no file at any path", async () => {
    expect(await createTeaLogins([join(dir, "x"), join(dir, "y")]).list()).toEqual([]);
    expect(await createTeaLogins([]).list()).toEqual([]);
  });

  test("non-array logins", async () => {
    const p = await file("n.yml", "logins: nope\n");
    expect(await createTeaLogins([p]).list()).toEqual([]);
  });

  test("tea is never run", async () => {
    const text = await Bun.file(join(import.meta.dir, "../../src/adapters/tea-config.ts")).text();
    expect(text).not.toContain("spawn");
  });
});
