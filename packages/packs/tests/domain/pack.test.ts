import { describe, expect, test } from "bun:test";
import { sameSource, type PackSourceSpec } from "../../src/domain/pack.ts";

const git = (url: string, ref: string): PackSourceSpec => ({ kind: "git", url, ref });

describe("sameSource", () => {
  const cases: [string, PackSourceSpec, PackSourceSpec, boolean][] = [
    ["equal git", git("https://x/a.git", "main"), git("https://x/a.git", "main"), true],
    ["different ref", git("https://x/a.git", "main"), git("https://x/a.git", "dev"), false],
    ["different url", git("https://x/a.git", "main"), git("https://x/b.git", "main"), false],
    ["equal folder", { kind: "folder", path: "/a" }, { kind: "folder", path: "/a" }, true],
    ["different folder", { kind: "folder", path: "/a" }, { kind: "folder", path: "/b" }, false],
    ["bundled", { kind: "bundled" }, { kind: "bundled" }, true],
    ["bundled vs git", { kind: "bundled" }, git("https://x/a.git", "main"), false],
  ];
  for (const [name, a, b, expected] of cases) {
    test(name, () => expect(sameSource(a, b)).toBe(expected));
  }
});
