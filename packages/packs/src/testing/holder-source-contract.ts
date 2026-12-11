import { describe, expect, test } from "bun:test";
import { idOf, type ProjectId } from "@livespec/contracts";
import type { Holder } from "@livespec/projects";
import type { HolderSource } from "../server/ports.ts";

export type HolderSourceHarness = {
  source: HolderSource;
  /** Makes `holder` hold `projectId` in the source under test. */
  hold(projectId: ProjectId, holder: Holder): void | Promise<void>;
};

export function describeHolderSourceContract(
  label: string,
  setup: () => HolderSourceHarness,
): void {
  describe(`${label} (HolderSource contract)`, () => {
    const project = idOf("project", "p1");

    test("a project without holders gives []", async () => {
      expect(await setup().source.holders(project)).toEqual([]);
    });

    test("added holders are returned", async () => {
      const h = setup();
      await h.hold(project, { kind: "change", id: "c1", title: "Add x" });
      await h.hold(project, { kind: "shaping", id: "s1" });
      await h.hold(idOf("project", "other"), { kind: "change", id: "c9" });
      expect(await h.source.holders(project)).toEqual([
        { kind: "change", id: "c1", title: "Add x" },
        { kind: "shaping", id: "s1" },
      ]);
    });
  });
}
