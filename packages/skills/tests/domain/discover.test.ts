import { describe, expect, test } from "bun:test";
import { file, skillMd } from "../testing/files.ts";
import { testCodec } from "../testing/test-codec.ts";
import { discoverSkills } from "../../src/domain/discover.ts";

const snap = (...files: ReturnType<typeof file>[]) => ({ revision: null, files });

describe("discoverSkills", () => {
  test("a root SKILL.md is one skill", () => {
    const r = discoverSkills(snap(file("SKILL.md", skillMd("root")), file("x.md", "1")), testCodec);
    expect(r.ok && r.value.map((s) => [s.name, s.dir, s.files.length])).toEqual([["root", "", 2]]);
  });

  test("nested skill folders belong only to the nested skill", () => {
    const r = discoverSkills(
      snap(
        file("a/SKILL.md", skillMd("a")),
        file("a/x.md", "1"),
        file("nested/b/SKILL.md", skillMd("b")),
        file("nested/b/y.md", "2"),
        file("a/inner/SKILL.md", skillMd("inner")),
        file("a/inner/z.md", "3"),
        file("readme.md", "ignored"),
      ),
      testCodec,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const by = Object.fromEntries(r.value.map((s) => [s.name, s]));
    expect(Object.keys(by).toSorted()).toEqual(["a", "b", "inner"]);
    expect(by.a?.files.map((f) => f.path).toSorted()).toEqual(["SKILL.md", "x.md"]);
    expect(by.a?.dir).toBe("a");
    expect(by.b?.dir).toBe("nested/b");
    expect(by.inner?.files.map((f) => f.path).toSorted()).toEqual(["SKILL.md", "z.md"]);
  });

  test("one invalid skill fails with its path", () => {
    const r = discoverSkills(
      snap(file("a/SKILL.md", skillMd("a")), file("b/SKILL.md", "no front matter")),
      testCodec,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("invalid-skill");
    if (r.error.code !== "invalid-skill") throw new Error("expected invalid-skill");
    expect(r.error.details.issues.map((i) => i.path)).toContain("b/SKILL.md");
  });

  test("no SKILL.md gives no-skills", () => {
    const r = discoverSkills(snap(file("a.md", "x")), testCodec);
    expect(!r.ok && r.error.code).toBe("no-skills");
  });

  test("duplicate names in one source are invalid", () => {
    const r = discoverSkills(
      snap(file("a/SKILL.md", skillMd("x")), file("b/SKILL.md", skillMd("x"))),
      testCodec,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    if (r.error.code !== "invalid-skill") throw new Error("expected invalid-skill");
    const paths = r.error.details.issues.map((i) => i.path);
    expect(paths).toContain("a/SKILL.md");
    expect(paths).toContain("b/SKILL.md");
  });
});
