import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Change } from "@livespec/changes";
import { idOf } from "@livespec/contracts";
import { InMemoryPackRepository } from "@livespec/packs/fakes";
import type { PackRecord, PackSourceSpec } from "@livespec/packs";
import { bunSkillCodec, createMaterialiser } from "@livespec/skills/server";
import { file, skillMd } from "@livespec/skills/testing";
import {
  packRepoOf,
  phaseEntriesOf,
} from "../../../apps/web/src/lib/server/composition/phase-entries.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-phase-entries-"));
});
afterEach(async () => {
  // The materialiser leaves read-only trees.
  await Bun.spawn(["chmod", "-R", "u+w", dir]).exited;
  await rm(dir, { recursive: true, force: true });
});

const SKILL = {
  name: "alpha",
  description: "Alpha skill",
  files: [file("SKILL.md", skillMd("alpha", "Alpha skill"))],
};

async function setup(source: PackSourceSpec, name = "loop", skills = ["alpha", "ghost"]) {
  const packs = new InMemoryPackRepository();
  await packs.insertPack({ id: "pk", name, source });
  await packs.insertVersion({
    id: "pv",
    packId: "pk",
    number: 1,
    sourceRevision: "r",
    contentHash: "h",
    manifest: {
      name,
      phases: [
        {
          id: "define",
          kind: "specify",
          gate: "human",
          checks: [],
          skills: { main: { required: skills, optional: [] } },
          subagents: [],
          fragments: {},
        },
      ],
      loops: {},
      limits: {},
    },
    skills: [SKILL],
    installedAt: new Date(0),
  });
  const entries = phaseEntriesOf({
    packs,
    materialiser: createMaterialiser(dir),
    codec: bunSkillCodec,
  });
  const change = {
    id: idOf("change", "c1"),
    state: { stage: "started", pin: { packId: "pk", versionId: "pv", number: 1 } },
  } as unknown as Change;
  return { entries, change, packs };
}

const phase = { phaseId: "define", kind: "specify", iteration: 1 } as const;

describe("phaseEntriesOf", () => {
  test("bundled pack renders the entry with the repo and a materialised skill path", async () => {
    const { entries, change } = await setup({ kind: "bundled" });
    const r = await entries.render({ change, phase });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.value).toContain("<phase-entered");
    expect(r.value).toContain("addyosmani/agent-skills:");
    // Materialised as <root>/v/<content hash>/<skill name>, an absolute path under the root.
    const line = r.value.split("\n").find((l) => l.includes("addyosmani/agent-skills:alpha — "));
    const path = line?.split(" — ")[1] ?? "";
    expect(path.startsWith(`${dir}/v/`)).toBe(true);
    expect(path.endsWith("/alpha")).toBe(true);
  });

  test("unknown skill names are skipped", async () => {
    const { entries, change } = await setup({ kind: "bundled" });
    const r = await entries.render({ change, phase });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.value).not.toContain("ghost");
  });

  test("git pack, https and ssh", async () => {
    for (const url of ["https://example.test/acme/loop.git", "git@example.test:acme/loop.git"]) {
      const { entries, change } = await setup({ kind: "git", url, ref: "main" });
      const r = await entries.render({ change, phase });
      if (!r.ok) throw new Error(r.error.message);
      expect(r.value).toContain("acme/loop:");
    }
  });

  test("folder pack uses local/<name>, sanitised", async () => {
    const a = await setup({ kind: "folder", path: "/x" }, "loop");
    const ra = await a.entries.render({ change: a.change, phase });
    if (!ra.ok) throw new Error(ra.error.message);
    expect(ra.value).toContain("local/loop:");
    const b = await setup({ kind: "folder", path: "/x" }, "my pack");
    const rb = await b.entries.render({ change: b.change, phase });
    if (!rb.ok) throw new Error(rb.error.message);
    expect(rb.value).toContain("local/my-pack:");
  });

  test("returnedFrom adds the return reason", async () => {
    const { entries, change } = await setup({ kind: "bundled" });
    const r = await entries.render({
      change,
      phase: { ...phase, iteration: 2 },
      returnedFrom: { phaseId: "plan", reason: "needs work" },
    });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.value).toContain("return-reason");
  });

  test("unknown version is unavailable", async () => {
    const { entries } = await setup({ kind: "bundled" });
    const change = {
      state: { stage: "started", pin: { packId: "pk", versionId: "nope", number: 1 } },
    } as unknown as Change;
    const r = await entries.render({ change, phase });
    expect(!r.ok && r.error.code).toBe("unavailable");
  });
});

describe("packRepoOf", () => {
  const pack = (source: PackSourceSpec, name = "n"): PackRecord => ({ id: "p", name, source });
  const git = (url: string) => pack({ kind: "git", url, ref: "main" });

  test("bundled and folder packs", () => {
    expect(packRepoOf(pack({ kind: "bundled" }))).toBe("addyosmani/agent-skills");
    expect(packRepoOf(pack({ kind: "folder", path: "/x" }))).toBe("local/n");
    expect(packRepoOf(pack({ kind: "folder", path: "/x" }, "my pack!"))).toBe("local/my-pack-");
  });

  test("git URLs give owner/repo without .git", () => {
    expect(packRepoOf(git("https://example.test/acme/loop.git"))).toBe("acme/loop");
    expect(packRepoOf(git("https://example.test/acme/loop"))).toBe("acme/loop");
    expect(packRepoOf(git("git@example.test:acme/loop.git"))).toBe("acme/loop");
    expect(packRepoOf(git("https://example.test/a b/l@p.git"))).toBe("a-b/l-p");
  });

  test("a git URL without two segments falls back to local/<name>", () => {
    expect(packRepoOf(git("loop.git"))).toBe("local/n");
  });
});
