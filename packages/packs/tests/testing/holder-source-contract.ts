import { describe, expect, test } from "bun:test";
import { idOf, type ProjectId } from "@livespec/contracts";
import type { Holder } from "@livespec/projects";
import type { HolderSource } from "../../src/server/ports.ts";

export type HolderSourceHarness = {
  source: HolderSource;
  /** Makes `holder` hold `projectId` in the source under test. */
  hold(projectId: ProjectId, holder: Holder): void | Promise<void>;
};

export type HolderSourceContractOptions = {
  /** Holder kinds the source under test returns; defaults to both. */
  kinds?: readonly Holder["kind"][];
};

const ALL_KINDS: readonly Holder["kind"][] = ["change", "shaping"];

export function describeHolderSourceContract(
  label: string,
  setup: () => HolderSourceHarness | Promise<HolderSourceHarness>,
  opts: HolderSourceContractOptions = {},
): void {
  const kinds = opts.kinds ?? ALL_KINDS;
  describe(`${label} (HolderSource contract)`, () => {
    const project = idOf("project", "p1");
    const held: readonly Holder[] = [
      { kind: "change", id: "c1", title: "Add x" },
      { kind: "shaping", id: "s1", title: "Shape y" },
    ];

    test("a project without holders gives []", async () => {
      expect(await (await setup()).source.holders(project)).toEqual([]);
    });

    test("added holders are returned", async () => {
      const h = await setup();
      const given = held.filter((holder) => kinds.includes(holder.kind));
      for (const holder of given) await h.hold(project, holder);
      await h.hold(idOf("project", "other"), { kind: kinds[0] ?? "change", id: "c9" });
      expect(await h.source.holders(project)).toEqual(given);
    });
  });
}
