import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { Shipment } from "../../src/domain/shipment.ts";
import type { ShipmentRepository } from "../../src/server/ports.ts";
import { PROJECT, problemOf, pullOf, shipmentIn } from "./builders.ts";

export type ShipmentRepositorySetup = () => Promise<{
  repo: ShipmentRepository;
  /** A second repository on the same database, as after a restart. */
  reopen: () => ShipmentRepository;
  dispose: () => Promise<void>;
}>;

const of = (changeId: string, s: Shipment): Shipment => ({
  ...s,
  changeId: idOf("change", changeId),
});

export function describeShipmentRepositoryContract(
  label: string,
  setup: ShipmentRepositorySetup,
): void {
  describe(`shipment repository contract: ${label}`, () => {
    let repo: ShipmentRepository;
    let reopen: () => ShipmentRepository;
    let dispose: () => Promise<void>;
    beforeEach(async () => {
      ({ repo, reopen, dispose } = await setup());
    });
    afterEach(async () => {
      await dispose();
    });

    test("Restart keeps the shipment", async () => {
      const open = of("chg-open", {
        ...shipmentIn.open(),
        stage: "open",
        pull: pullOf({
          checks: [
            { name: "ci-ok", state: "success", url: "https://ci.test/1", required: true },
            { name: "lint-docs", state: "failure" },
          ],
        }),
      });
      const unrecorded = of("chg-unrecorded", shipmentIn.unrecorded());
      await repo.insert(open);
      await repo.insert(unrecorded);
      const restarted = reopen();
      expect(await restarted.get(open.changeId)).toEqual(open);
      expect(await restarted.get(unrecorded.changeId)).toEqual(unrecorded);
    });

    test.each(Object.entries(shipmentIn))("the %s stage is read back", async (_stage, make) => {
      const s = make();
      await repo.insert(s);
      expect(await repo.get(s.changeId)).toEqual(s);
    });

    test("optional data is read back, present or absent", async () => {
      const { approvedHead: _head, ...headless } = shipmentIn.publishing();
      const bare = of("chg-a", headless);
      const full = of("chg-b", {
        ...shipmentIn.publishing(),
        stage: "publishing",
        pull: pullOf(),
        problem: problemOf(),
      });
      await repo.insert(bare);
      await repo.insert(full);
      expect(await repo.get(bare.changeId)).toStrictEqual(bare);
      expect(await repo.get(full.changeId)).toStrictEqual(full);
    });

    test("a waiting approval is kept over a restart and dropped by the next save", async () => {
      const waiting: Shipment = {
        ...shipmentIn.merging(),
        stage: "merging",
        pull: pullOf(),
        approvalWaiting: true,
      };
      await repo.insert(waiting);
      expect(await reopen().get(waiting.changeId)).toStrictEqual(waiting);
      const ended: Shipment = { ...shipmentIn.open(), version: 2 };
      expect(await repo.save(ended, 1)).toBe(true);
      expect(await repo.get(ended.changeId)).toStrictEqual(ended);
    });

    test("an unknown change has no shipment", async () => {
      expect(await repo.get(idOf("change", "nope"))).toBeUndefined();
    });

    test("a change has at most one shipment", async () => {
      await repo.insert(shipmentIn.open());
      await expect(repo.insert(shipmentIn.publishing())).rejects.toThrow();
    });

    test("save replaces the shipment at the expected version", async () => {
      await repo.insert(shipmentIn.unrecorded());
      const next: Shipment = { ...shipmentIn.open(), version: 2 };
      expect(await repo.save(next, 1)).toBe(true);
      expect(await repo.get(next.changeId)).toStrictEqual(next);
    });

    test("Stale write is refused", async () => {
      const stored = shipmentIn.open();
      await repo.insert(stored);
      expect(await repo.save({ ...shipmentIn.merging(), version: 3 }, 2)).toBe(false);
      expect(await repo.get(stored.changeId)).toEqual(stored);
    });

    test("save of an unknown shipment writes nothing", async () => {
      const s = shipmentIn.open();
      expect(await repo.save(s, 1)).toBe(false);
      expect(await repo.get(s.changeId)).toBeUndefined();
    });

    test("byProject lists the shipments of one project in change id order", async () => {
      await repo.insert(of("chg-b", shipmentIn.open()));
      await repo.insert(of("chg-a", shipmentIn.merged()));
      await repo.insert(of("chg-c", { ...shipmentIn.open(), projectId: idOf("project", "other") }));
      expect((await repo.byProject(PROJECT)).map((s) => s.changeId)).toEqual([
        idOf("change", "chg-a"),
        idOf("change", "chg-b"),
      ]);
    });

    test("inStages lists only those stages, across projects", async () => {
      await repo.insert(of("chg-d", shipmentIn.landing()));
      await repo.insert(of("chg-b", shipmentIn.open()));
      await repo.insert(
        of("chg-c", { ...shipmentIn.merging(), projectId: idOf("project", "other") }),
      );
      const ids = (await repo.inStages(["landing", "merging"])).map((s) => s.changeId);
      expect(ids).toEqual([idOf("change", "chg-c"), idOf("change", "chg-d")]);
      expect(await repo.inStages([])).toEqual([]);
    });
  });
}
