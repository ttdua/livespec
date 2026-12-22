import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ProjectId } from "@livespec/contracts";
import { describeHolderSourceContract } from "@livespec/packs/testing";
import { inMemoryShapingRepositories } from "../fakes/repository.ts";
import { createShapingHolderSource } from "../../src/server/holder-source.ts";
import type { Shaping } from "../../src/domain/shaping.ts";
import { shapingOf } from "../testing/repository-contract.ts";
import { P1, must, open, setupShapings, type Harness } from "./test-support.ts";

const activeShaping = (projectId: ProjectId, id: string, title: string): Shaping =>
  shapingOf(id, {
    id: idOf("shaping", id),
    projectId,
    title,
    state: { stage: "active", activatedAt: new Date(2000) },
  });

describeHolderSourceContract(
  "shaping holder source",
  () => {
    const repo = inMemoryShapingRepositories()();
    return {
      source: createShapingHolderSource(repo),
      hold: (projectId, holder) =>
        repo.insert(activeShaping(projectId, holder.id, holder.title ?? holder.id), []),
    };
  },
  { kinds: ["shaping"] },
);

let h: Harness | undefined;
afterEach(async () => {
  await h?.dispose();
  h = undefined;
});

describe("shaping holder source over the service", () => {
  test("An open Shaping holds the pack", async () => {
    const hh = (h = await setupShapings({ limit: 2 }));
    const active = await open(hh, { title: "Rate limits" });
    const queued = await open(hh, { title: "Second" });
    const third = await open(hh, { title: "Third" });
    const declined = await open(hh, { title: "Gone" });
    must(await hh.service.decline(declined.id, "no", "user"));
    const source = createShapingHolderSource(hh.repo());
    const holders = await source.holders(P1);
    expect(holders.map((x) => x.id).toSorted()).toEqual(
      [active.id, queued.id, third.id].toSorted(),
    );
    expect(holders.find((x) => x.id === active.id)).toEqual({
      kind: "shaping",
      id: active.id,
      title: "Rate limits",
    });
    expect(holders.some((x) => x.id === declined.id)).toBe(false);
  });
});
