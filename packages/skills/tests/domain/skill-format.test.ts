import { describe, expect, test } from "bun:test";
import { file, skillMd } from "../testing/files.ts";
import { testCodec } from "../testing/test-codec.ts";
import { parseSkill } from "../../src/domain/skill-format.ts";

const parse = (files: ReturnType<typeof file>[], dir = "") => parseSkill(dir, files, testCodec);
const issues = (r: ReturnType<typeof parse>) => (r.ok ? [] : r.error.details.issues);

describe("parseSkill", () => {
  test("Valid skill is accepted", () => {
    const r = parse([
      file("SKILL.md", skillMd("code-review", "Review code")),
      file("checklist.md", "x"),
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.name).toBe("code-review");
    expect(r.value.files).toHaveLength(2);
    expect(r.value.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.value.dir).toBe("");
  });

  test("Invalid name is rejected", () => {
    const r = parse([file("SKILL.md", skillMd("Code_Review"))]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("invalid-skill");
    expect(issues(r).some((i) => i.path.endsWith("name"))).toBe(true);
  });

  test("Oversized skill is rejected", () => {
    const big = { path: "big.bin", bytes: new Uint8Array(5 * 1024 * 1024 + 1) };
    const r = parseSkill("", [file("SKILL.md", skillMd("a")), big], testCodec);
    expect(issues(r).some((i) => i.message.includes("5 MiB"))).toBe(true);
  });

  test("501 files are rejected", () => {
    const files = [file("SKILL.md", skillMd("a"))];
    for (let i = 0; i < 500; i++) files.push(file(`f${i}.txt`, "x"));
    expect(issues(parse(files)).some((i) => i.message.includes("500"))).toBe(true);
  });

  test("Missing front matter is invalid", () => {
    const r = parse([file("SKILL.md", "# Title\n")]);
    expect(r.ok).toBe(false);
    expect(issues(r).some((i) => i.message.includes("front matter"))).toBe(true);
  });

  test("paths differing only by case collide", () => {
    const r = parse([file("SKILL.md", skillMd("a")), file("A.md", "x"), file("a.md", "y")]);
    expect(issues(r)).toEqual([{ path: "a.md", message: "path collides with A.md" }]);
  });

  test("a file path that is a folder of another path collides", () => {
    const r = parse([file("SKILL.md", skillMd("a")), file("a", "x"), file("a/b", "y")]);
    expect(issues(r)).toEqual([{ path: "a/b", message: "path collides with a" }]);
  });

  test("a folder without SKILL.md is invalid", () => {
    expect(parse([file("a.md", "x")]).ok).toBe(false);
  });

  test("Name comes from the front matter", () => {
    const r = parse([file("SKILL.md", skillMd("code-review"))], "review");
    expect(r.ok && r.value.name).toBe("code-review");
    expect(r.ok && r.value.dir).toBe("review");
  });

  test("empty and oversized descriptions are invalid", () => {
    expect(parse([file("SKILL.md", '---\nname: a\ndescription: ""\n---\n')]).ok).toBe(false);
    expect(parse([file("SKILL.md", skillMd("a", "x".repeat(1025)))]).ok).toBe(false);
    expect(parse([file("SKILL.md", skillMd("a", "x".repeat(1024)))]).ok).toBe(true);
  });

  test("parses front matter with CRLF and BOM", () => {
    const text = "\uFEFF---\r\nname: a\r\ndescription: d\r\n---\r\nbody\r\n";
    const r = parse([file("SKILL.md", text)]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const raw = new TextEncoder().encode(text);
    expect(r.value.files[0]?.bytes).toEqual(raw);
  });

  test.each(["/abs.md", "../x.md", "a/../x.md", "a\\b.md", "a\0b.md", "a//b.md", ""])(
    "invalid file path %j is rejected",
    (path) => {
      const r = parse([file("SKILL.md", skillMd("a")), file(path, "x")]);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("invalid-skill");
    },
  );

  test("front matter over 64 KiB is invalid", () => {
    const text = `---\nname: a\ndescription: d\nx: ${"y".repeat(64 * 1024)}\n---\n`;
    expect(parse([file("SKILL.md", text)]).ok).toBe(false);
  });

  test("non-string name or description is invalid", () => {
    expect(parse([file("SKILL.md", "---\nname: 123\ndescription: d\n---\n")]).ok).toBe(false);
    expect(parse([file("SKILL.md", "---\nname: a\ndescription: 5\n---\n")]).ok).toBe(false);
  });

  test("YAML that throws or is not an object is invalid", () => {
    expect(parse([file("SKILL.md", "---\n: : [\n---\n")]).ok).toBe(false);
    expect(parse([file("SKILL.md", "---\n- a\n- b\n---\n")]).ok).toBe(false);
  });
});
