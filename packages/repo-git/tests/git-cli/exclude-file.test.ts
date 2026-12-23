import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendExcludes } from "../../src/git-cli/exclude-file.ts";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "exclude-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const file = () => join(dir, "info", "exclude");

describe("appendExcludes", () => {
  test("creates info/ and the file", async () => {
    await appendExcludes(dir, ["a/", "b"]);
    expect(readFileSync(file(), "utf8")).toBe("a/\nb\n");
  });

  test("skips lines already present", async () => {
    await appendExcludes(dir, ["a/"]);
    await appendExcludes(dir, ["a/", "b"]);
    expect(readFileSync(file(), "utf8")).toBe("a/\nb\n");
  });

  test("skips repeats within one call", async () => {
    await appendExcludes(dir, ["a/", "a/"]);
    expect(readFileSync(file(), "utf8")).toBe("a/\n");
  });

  test("keeps comments and adds a missing final newline", async () => {
    mkdirSync(join(dir, "info"));
    writeFileSync(file(), "# note\nold");
    await appendExcludes(dir, ["new"]);
    expect(readFileSync(file(), "utf8")).toBe("# note\nold\nnew\n");
  });

  test("leaves the file untouched when nothing is new", async () => {
    mkdirSync(join(dir, "info"));
    writeFileSync(file(), "a");
    await appendExcludes(dir, ["a"]);
    expect(readFileSync(file(), "utf8")).toBe("a");
  });
});

describe("appendExcludes on a file that cannot be written", () => {
  test.skipIf(process.getuid?.() === 0)("succeeds when there is nothing to add", async () => {
    mkdirSync(join(dir, "info"));
    writeFileSync(file(), "a/\n", { mode: 0o444 });
    await appendExcludes(dir, ["a/"]);
    await expect(appendExcludes(dir, ["b/"])).rejects.toThrow();
    expect(readFileSync(file(), "utf8")).toBe("a/\n");
  });
});

describe("appendExcludes on a link", () => {
  test("fails and leaves the target unchanged", async () => {
    mkdirSync(join(dir, "info"));
    const target = join(dir, "target");
    writeFileSync(target, "mine\n");
    symlinkSync(target, file());
    await expect(appendExcludes(dir, ["a/"])).rejects.toThrow();
    expect(readFileSync(target, "utf8")).toBe("mine\n");
  });
});
