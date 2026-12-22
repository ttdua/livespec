import { describe, expect, test } from "bun:test";
import { bunSkillCodec } from "@livespec/skills/server";
import { loadManifest } from "../../src/domain/load-manifest.ts";
import { skillReferences } from "../../src/domain/manifest.ts";
import { setupPacks } from "../server/test-support.ts";
import { renderBundledFiles, BUNDLED_FILES_MODULE } from "../../scripts/gen-bundled-packs.ts";
import { bundledAgentSkills } from "../../src/bundled/agent-skills.ts";
import { AGENT_SKILLS_COMMIT } from "../../src/bundled/bundled-files.ts";
import { installBundledPacks } from "../../src/bundled/install-bundled.ts";

describe("bundled agent-skills pack", () => {
  test("loads, validates and records the pinned commit", async () => {
    const src = await bundledAgentSkills();
    expect(src.source).toEqual({ kind: "bundled" });
    expect(src.snapshot.revision).toBe(AGENT_SKILLS_COMMIT);
    const loaded = loadManifest(src.snapshot, bunSkillCodec);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.value.manifest.name).toBe("agent-skills");
    expect(loaded.value.manifest.phases.map((p) => [p.id, p.kind])).toEqual([
      ["define", "specify"],
      ["plan", "plan"],
      ["build", "build"],
      ["review", "review"],
      ["ship", "ship"],
    ]);
    const names = new Set(loaded.value.skills.map((s) => s.name));
    for (const ref of skillReferences(loaded.value.manifest))
      expect(names.has(ref.name)).toBe(true);
  });

  test("installing twice leaves exactly one version", async () => {
    const t = setupPacks();
    await installBundledPacks(t.service);
    await installBundledPacks(t.service);
    expect((await t.repo.versions("agent-skills")).length).toBe(1);
  });

  test("bundled-files.ts is up to date (run `bun packages/packs/scripts/gen-bundled-packs.ts`)", async () => {
    const committed = await Bun.file(BUNDLED_FILES_MODULE).text();
    expect(await renderBundledFiles()).toBe(committed);
  });
});
