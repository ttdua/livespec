import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Shipment } from "../../src/domain/shipment.ts";
import { saveShipment } from "../../src/server/write.ts";
import { problemOf, pullOf, shipmentIn } from "../testing/builders.ts";
import { setupShipping, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupShipping();
});
afterEach(() => h.dispose());

const events = () => h.bus.published.map((e) => ({ type: e.type, payload: e.payload }));
const changed = (version: number) => ({
  type: "shipment.changed",
  payload: { changeId: shipmentIn.open().changeId, version },
});

test("a new shipment is stored and announced after commit", async () => {
  const s = shipmentIn.publishing();
  let storedAtPublish: Shipment | undefined;
  h.bus.subscribe("shipment.changed", async () => {
    storedAtPublish = await h.shipment(s.changeId);
  });
  expect(await saveShipment(h.deps, undefined, s)).toEqual(s);
  expect(storedAtPublish).toEqual(s);
  expect(events()).toEqual([changed(1)] as never);
});

test("a second first write is stale", async () => {
  const s = shipmentIn.publishing();
  await saveShipment(h.deps, undefined, s);
  expect(await saveShipment(h.deps, undefined, shipmentIn.open())).toBe("stale");
  expect(await h.shipment(s.changeId)).toEqual(s);
});

test("a lost race writes and publishes nothing", async () => {
  const s = shipmentIn.open();
  await h.repo().insert({ ...s, version: 5 });
  expect(await saveShipment(h.deps, s, { ...shipmentIn.merging(), version: 2 })).toBe("stale");
  expect(await h.shipment(s.changeId)).toEqual({ ...s, version: 5 });
  expect(events()).toEqual([]);
});

test("only a changed stage or problem is a shipment.changed", async () => {
  const s = shipmentIn.publishing();
  await h.repo().insert(s);
  const bumped: Shipment = { ...s, version: 2 };
  const failing: Shipment = { ...s, version: 3, problem: problemOf() };
  await saveShipment(h.deps, s, bumped);
  expect(events()).toEqual([]);
  await saveShipment(h.deps, bumped, failing);
  await saveShipment(h.deps, failing, { ...failing, version: 4, problem: problemOf() });
  expect(events()).toEqual([changed(3)] as never);
});

test("a waiting approval alone is a shipment.changed", async () => {
  const s: Shipment = { ...shipmentIn.merging(), stage: "merging", pull: pullOf() };
  const waiting: Shipment = { ...s, version: 2, approvalWaiting: true };
  await h.repo().insert(s);
  await saveShipment(h.deps, s, waiting);
  await saveShipment(h.deps, waiting, { ...waiting, version: 3 });
  expect(events()).toEqual([changed(2)] as never);
});

test("the shipment itself as next writes nothing", async () => {
  const s = shipmentIn.open();
  expect(await saveShipment(h.deps, s, s)).toBe(s);
  expect(await h.shipment(s.changeId)).toBeUndefined();
});

test("a changed pull request is a pull-request.checks-changed, whatever the check order", async () => {
  const a = { name: "a", state: "success" } as const;
  const b = { name: "b", state: "pending" } as const;
  const s: Shipment = { ...shipmentIn.open(), stage: "open", pull: pullOf({ checks: [a, b] }) };
  const reordered: Shipment = { ...s, version: 2, pull: pullOf({ checks: [b, a] }) };
  await h.repo().insert(s);
  await saveShipment(h.deps, s, reordered);
  expect(events()).toEqual([]);
  await saveShipment(h.deps, reordered, { ...s, version: 3, pull: pullOf({ checks: [a] }) });
  expect(events()).toEqual([
    {
      type: "pull-request.checks-changed",
      payload: { changeId: s.changeId, number: 7, state: "success" },
    },
  ] as never);
});
