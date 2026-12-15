import type { PackSource } from "@livespec/packs";

export const FIXTURE_PACK = "fixture-pack";

const MANIFEST = `name: ${FIXTURE_PACK}
phases:
  - id: build
    kind: build
    gate: self
    checks: []
    skills:
      main:
        required: [fixture-pack-skill]
        optional: []
    subagents: []
    fragments: {}
loops: {}
limits: {}
`;

const SKILL = `---
name: fixture-pack-skill
description: Skill of the fixture pack
---
# fixture-pack-skill
`;

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

/** The second workflow pack, installed from memory; the source kind is `bundled` since nothing is fetched. */
export const fixturePackSource: PackSource = {
  source: { kind: "bundled" },
  snapshot: {
    revision: "fixture-1",
    files: [
      { path: "manifest.yaml", bytes: bytes(MANIFEST) },
      { path: "skills/fixture-pack-skill/SKILL.md", bytes: bytes(SKILL) },
    ],
  },
};
