import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import type { PackSkill } from "@livespec/skills";
import { contentHash } from "../../src/domain/content-hash.ts";
import type { PackManifest } from "../../src/domain/manifest.ts";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const bytes = (s: string) => new TextEncoder().encode(s);

const manifest: PackManifest = { name: "p", phases: [], loops: { a: 1, b: 2 }, limits: {} };
const skill = (name: string, body: string): PackSkill => ({
  name,
  description: `${name} d`,
  files: [{ path: "SKILL.md", bytes: bytes(body) }],
});

describe("contentHash", () => {
  test("same manifest and skills give the same hash regardless of key order", () => {
    const reordered: PackManifest = { limits: {}, loops: { b: 2, a: 1 }, phases: [], name: "p" };
    const skills = [skill("x", "one")];
    expect(contentHash(manifest, skills, sha256)).toBe(contentHash(reordered, skills, sha256));
  });

  test("any skill byte change gives a different hash", () => {
    expect(contentHash(manifest, [skill("x", "one")], sha256)).not.toBe(
      contentHash(manifest, [skill("x", "onf")], sha256),
    );
  });

  test("skills order is significant", () => {
    const a = skill("a", "1");
    const b = skill("b", "2");
    expect(contentHash(manifest, [a, b], sha256)).not.toBe(contentHash(manifest, [b, a], sha256));
  });

  test("a manifest change gives a different hash", () => {
    expect(contentHash(manifest, [], sha256)).not.toBe(
      contentHash({ ...manifest, name: "q" }, [], sha256),
    );
  });
});
