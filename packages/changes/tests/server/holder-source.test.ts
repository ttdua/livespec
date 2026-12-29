import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ProjectId } from "@livespec/contracts";
import { describeHolderSourceContract } from "@livespec/packs/testing";
import type { Change } from "../../src/domain/change.ts";
import { inMemoryChangeRepositories } from "../fakes/repository.ts";
import { createChangeHolderSource } from "../../src/server/holder-source.ts";
import { P1, create, moveTo, must, setupChanges, started, type Harness } from "./test-support.ts";

function startedChange(projectId: ProjectId, id: string, name: string): Change {
  return {
    id: idOf("change", id),
    projectId,
    name,
    createdAt: new Date(0),
    priority: "normal",
    dependsOn: [],
    context: { summary: "s", references: [], notes: [] },
    state: {
      stage: "started",
      pin: { packId: "agent-skills", versionId: "v2", number: 2 },
      phase: { phaseId: "define", kind: "specify", iteration: 1 },
      paused: false,
      mainSessionOpened: false,
      startedAt: new Date(0),
      changeIterations: 0,
      leftPlan: false,
      phaseIterations: { define: 1 },
    },
    version: 1,
  };
}

describeHolderSourceContract(
  "change holder source",
  () => {
    const repo = inMemoryChangeRepositories()();
    return {
      source: createChangeHolderSource(repo),
      hold: (projectId, holder) =>
        repo.insert(startedChange(projectId, holder.id, holder.title ?? holder.id)),
    };
  },
  { kinds: ["change"] },
);

describe("change holder source over the service", () => {
  let h: Harness | undefined;
  afterEach(() => h?.dispose());

  test("Started changes hold the pack", async () => {
    h = await setupChanges();
    await create(h, "draft");
    const rateLimit = await started(h, "rate-limit");
    const shipped = await started(h, "shipped");
    await moveTo(h, shipped.id, "ship");
    h.gates.approve(shipped.id, "ship", 1);
    must(await h.service.recordMerge(shipped.id, "abc"));

    const source = createChangeHolderSource(h.repo());
    expect(await source.holders(P1)).toEqual([
      { kind: "change", id: rateLimit.id, title: "rate-limit" },
    ]);
  });
});
