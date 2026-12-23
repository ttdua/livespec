import { idOf } from "@livespec/contracts";
import type { ShipProblem, ShippedPull, Shipment } from "../../src/domain/shipment.ts";

export const CHANGE = idOf("change", "chg-1");
export const PROJECT = idOf("project", "prj-1");
export const REQUEST = idOf("request", "req-1");

export const pullOf = (patch: Partial<ShippedPull> = {}): ShippedPull => ({
  number: 7,
  url: "https://forge.test/acme/api/pulls/7",
  headSha: "head-1",
  base: "main",
  state: "open",
  checks: [],
  pushedAt: new Date(1_000),
  ...patch,
});

export const problemOf = (patch: Partial<ShipProblem> = {}): ShipProblem => ({
  step: "publish",
  code: "unavailable",
  message: "the forge could not be reached",
  ...patch,
});

const BASE = {
  changeId: CHANGE,
  projectId: PROJECT,
  requestId: REQUEST,
  approvedHead: "head-1",
  version: 1,
};

/** One shipment of each stage, each with the data its stage carries. */
export const shipmentIn = {
  publishing: (): Shipment => ({ ...BASE, stage: "publishing" }),
  open: (): Shipment => ({ ...BASE, stage: "open", pull: pullOf() }),
  merging: (): Shipment => ({ ...BASE, stage: "merging", pull: pullOf() }),
  landing: (): Shipment => ({
    ...BASE,
    stage: "landing",
    pull: pullOf({ state: "merged" }),
    mergeSha: "merge-1",
  }),
  unrecorded: (): Shipment => ({
    ...BASE,
    stage: "unrecorded",
    pull: pullOf({ state: "merged" }),
    mergeSha: "merge-1",
    problem: problemOf({ step: "record", code: "head-moved" }),
  }),
  merged: (): Shipment => ({
    ...BASE,
    stage: "merged",
    pull: pullOf({ state: "merged" }),
    mergeSha: "merge-1",
  }),
  abandoned: (): Shipment => ({ ...BASE, stage: "abandoned" }),
} satisfies Record<Shipment["stage"], () => Shipment>;
