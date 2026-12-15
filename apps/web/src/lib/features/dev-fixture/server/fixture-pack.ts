import type { PackSource } from "@livespec/packs";

export const FIXTURE_PACK = "fixture-pack";

export const TWO_REVIEWS_PACK = "two-reviews";

type FixturePhase = { id: string; kind: string; gate: "self" | "human" };

function manifestOf(name: string, phases: readonly FixturePhase[]): string {
  const entries = phases.map(
    (p) => `  - id: ${p.id}
    kind: ${p.kind}
    gate: ${p.gate}
    checks: []
    skills:
      main:
        required: [fixture-pack-skill]
        optional: []
    subagents: []
    fragments: {}
`,
  );
  return `name: ${name}\nphases:\n${entries.join("")}loops: {}\nlimits: {}\n`;
}

const MANIFEST = manifestOf(FIXTURE_PACK, [{ id: "build", kind: "build", gate: "self" }]);

const TWO_REVIEWS_MANIFEST = manifestOf(TWO_REVIEWS_PACK, [
  { id: "define", kind: "specify", gate: "human" },
  { id: "build", kind: "build", gate: "self" },
  { id: "review-1", kind: "review", gate: "self" },
  { id: "review-2", kind: "review", gate: "self" },
  { id: "ship", kind: "ship", gate: "human" },
]);

const SKILL = `---
name: fixture-pack-skill
description: Skill of the fixture pack
---
# fixture-pack-skill
`;

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const sourceOf = (revision: string, manifest: string): PackSource => ({
  source: { kind: "bundled" },
  snapshot: {
    revision,
    files: [
      { path: "manifest.yaml", bytes: bytes(manifest) },
      { path: "skills/fixture-pack-skill/SKILL.md", bytes: bytes(SKILL) },
    ],
  },
});

/** The second workflow pack, installed from memory; the source kind is `bundled` since nothing is fetched. */
export const fixturePackSource: PackSource = sourceOf("fixture-1", MANIFEST);

/** A pack whose flow has two phases of the `review` kind. */
export const twoReviewsPackSource: PackSource = sourceOf("two-reviews-1", TWO_REVIEWS_MANIFEST);
