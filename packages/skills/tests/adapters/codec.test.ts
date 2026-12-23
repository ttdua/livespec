import { expect, test } from "bun:test";
import { bunSkillCodec } from "../../src/adapters/codec.ts";

test("sha256 is lower-case hex", () => {
  expect(bunSkillCodec.sha256(new TextEncoder().encode("abc"))).toBe(
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("parseYaml parses and throws on invalid YAML", () => {
  expect(bunSkillCodec.parseYaml("a: 1")).toEqual({ a: 1 });
  expect(() => bunSkillCodec.parseYaml("a: [")).toThrow();
});
