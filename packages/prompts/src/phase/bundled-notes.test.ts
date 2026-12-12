import { describe, expect, test } from "bun:test";
import { bundledAgentSkills, loadManifest } from "@livespec/packs";
import { bunSkillCodec } from "@livespec/skills/server";
import { LABELS } from "../labels.ts";
import { renderPhaseEntry } from "./render-phase-entry.ts";

const REPO = "addyosmani/agent-skills";

async function bundledPhases() {
  const loaded = loadManifest((await bundledAgentSkills()).snapshot, bunSkillCodec);
  if (!loaded.ok) throw new Error("bundled pack does not load");
  return loaded.value.manifest.phases;
}

describe("bundled pack notes", () => {
  test("define renders a spec-driven-development note for main", async () => {
    const phase = (await bundledPhases()).find((p) => p.id === "define");
    if (phase === undefined) throw new Error("no define phase");
    const r = renderPhaseEntry({
      phase,
      iteration: 1,
      packRepo: REPO,
      role: "main",
      skills: [
        {
          name: "spec-driven-development",
          path: "/fake/spec-driven-development/SKILL.md",
          required: true,
        },
      ],
    });
    if (!r.ok) throw new Error(JSON.stringify(r.error.details.issues));
    const label = LABELS["packNotes"];
    expect(label).toBeDefined();
    if (label === undefined) return;
    const notes = r.value.slice(r.value.indexOf(label));
    expect(notes).toContain("spec-driven-development");
    expect(notes).toContain("skip the Plan and Tasks steps");
  });

  test("fragment keys per phase", async () => {
    const keys = (await bundledPhases()).map((p) => [p.id, Object.keys(p.fragments).toSorted()]);
    expect(keys).toEqual([
      ["define", ["main"]],
      ["plan", ["main"]],
      ["build", ["main", "reviewer"]],
      ["review", ["main", "reviewer"]],
      ["ship", ["main"]],
    ]);
  });
});
