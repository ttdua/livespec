import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { InMemoryPackRepository } from "../fakes/repositories.ts";
import type { HolderSource } from "../../src/server/ports.ts";
import { createWorkflowPackGuard } from "../../src/server/workflow-pack-guard.ts";

const project = idOf("project", "project-1");
const source = (...holders: Awaited<ReturnType<HolderSource["holders"]>>): HolderSource => ({
  holders: async () => holders,
});
const setup = async (...sources: HolderSource[]) => {
  const repo = new InMemoryPackRepository();
  await repo.insertPack({ id: "demo", name: "demo", source: { kind: "bundled" } });
  return createWorkflowPackGuard({ repo, sources });
};

describe("createWorkflowPackGuard", () => {
  test("no holders and installed pack passes", async () => {
    const guard = await setup(source(), source());
    expect((await guard.check(project, "demo")).ok).toBe(true);
  });

  test("names every holder of every source", async () => {
    const guard = await setup(
      source({ kind: "change", id: "c1", title: "Add login" }),
      source({ kind: "shaping", id: "s1" }),
    );
    const r = await guard.check(project, "demo");
    expect(!r.ok && r.error.code).toBe("pack-switch-refused");
    if (r.ok) return;
    expect(r.error.details).toEqual({
      holders: [
        { kind: "change", id: "c1", title: "Add login" },
        { kind: "shaping", id: "s1" },
      ],
    });
    expect(r.error.message).toContain("change c1 (Add login)");
    expect(r.error.message).toContain("shaping s1");
  });

  test("uninstalled pack is refused", async () => {
    const guard = await setup(source());
    const r = await guard.check(project, "ghost");
    expect(!r.ok && r.error.code).toBe("pack-not-installed");
  });

  test("holders win over an uninstalled pack", async () => {
    const guard = await setup(source({ kind: "change", id: "c1" }));
    const r = await guard.check(project, "ghost");
    expect(!r.ok && r.error.code).toBe("pack-switch-refused");
  });
});
