import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { transact } from "@livespec/store";
import { findingsReportInUnit } from "../../src/index.ts";
import { unitRepo } from "../../src/server/deps.ts";
import { CHANGE, findingOf, roundOf } from "../testing/builders.ts";
import { findingItem, must, setupReviews, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupReviews();
});
afterEach(() => h.dispose());

const api = idOf("unit", "api");
const phase = (id: string, checks: string[] = []) => ({
  id,
  kind: "review" as const,
  checks,
});

async function round(patch: Record<string, unknown>, items: unknown[] = [], complete = true) {
  const r = must(await h.open(patch));
  const added = must(await h.service.submitFindings(r.id, items));
  if (complete) must(await h.service.completeReview(r.id));
  return { round: r, ids: added.accepted.map((f) => f.id) };
}

/** Moves the change to phase `id`, so the next round opens there. */
async function enterPhase(id: string) {
  h.changes.set({
    ...(await h.changes.get(CHANGE))!,
    phase: { id, kind: "review", iteration: 1, checks: [] },
  });
}

describe("exitCheck", () => {
  test("Spec review findings block define", async () => {
    await enterPhase("define");
    const { ids } = await round({}, [findingItem({ severity: "minor" })]);
    expect(
      await h.service.exitCheck.issues({
        change: { id: CHANGE },
        phase: phase("define"),
        iteration: 1,
      }),
    ).toEqual([
      expect.objectContaining({ source: "reviews", code: "open-finding", subject: ids[0] }),
    ]);
  });

  test("A phase without a review is not blocked, whatever other phases hold", async () => {
    await round({}, [findingItem()]);
    expect(
      await h.service.exitCheck.issues({
        change: { id: CHANGE },
        phase: phase("plan"),
        iteration: 1,
      }),
    ).toEqual([]);
  });

  test("an iteration-1 open finding is reported after a return", async () => {
    await round({}, [findingItem()]);
    const issues = await h.service.exitCheck.issues({
      change: { id: CHANGE },
      phase: phase("review"),
      iteration: 2,
    });
    expect(issues.map((i) => i.code)).toEqual(["open-finding"]);
  });

  test("review-clean reports a stale review against the head", async () => {
    await round({});
    h.heads.setHead(CHANGE, "abc2");
    const issues = await h.service.exitCheck.issues({
      change: { id: CHANGE },
      phase: phase("review", ["review-clean"]),
      iteration: 1,
    });
    expect(issues.map((i) => i.code)).toEqual(["review-stale"]);
  });
});

describe("reviewFindings.ofPhase", () => {
  const query = { changeId: CHANGE, phaseId: "review", iteration: 1, review: "plan" } as const;

  test("Gate sees dispositions", async () => {
    const { ids } = await round({}, [findingItem(), findingItem({ title: "Other" })]);
    must(
      await h.service.closeFindings(CHANGE, [
        { findingId: ids[1], kind: "rejected", reason: "not real" },
      ]),
    );
    const report = await h.service.reviewFindings.ofPhase(query);
    expect(report.ran).toBe(true);
    expect(report.findings).toEqual([
      expect.objectContaining({ id: ids[0], title: "Missing guard", open: true }),
      expect.objectContaining({ id: ids[1], disposition: "rejected", open: false }),
    ]);
  });

  test("A running review blocks the gate", async () => {
    const { round: r } = await round({}, [], false);
    expect(await h.service.reviewFindings.ofPhase(query)).toEqual({
      ran: true,
      findings: [
        { id: `round:${r.id}`, title: "Review in progress", severity: "major", open: true },
      ],
    });
  });

  test("no round in the phase means ran false, whatever other phases hold", async () => {
    await round({}, [findingItem()]);
    expect(await h.service.reviewFindings.ofPhase({ ...query, phaseId: "define" })).toEqual({
      ran: false,
      findings: [],
    });
  });
});

describe("reviewFindings.ofPhase of a cancelled round", () => {
  const query = { changeId: CHANGE, phaseId: "review", iteration: 1, review: "plan" } as const;

  test("a phase with only a cancelled round without findings has not run", async () => {
    const { round: r } = await round({}, [], false);
    must(await h.service.cancelRound(r.id, "stopped"));
    expect(await h.service.reviewFindings.ofPhase(query)).toEqual({ ran: false, findings: [] });
  });

  test("an open finding of a cancelled round is reported and counts as ran", async () => {
    const { round: r, ids } = await round({}, [findingItem()], false);
    must(await h.service.cancelRound(r.id, "stopped"));
    const report = await h.service.reviewFindings.ofPhase(query);
    expect(report.ran).toBe(true);
    expect(report.findings).toEqual([expect.objectContaining({ id: ids[0], open: true })]);
  });
});

describe("unitReviews.ofChange", () => {
  const unit = { subject: { kind: "unit", unitId: api } };
  beforeEach(() => {
    h.unitFiles.set(CHANGE, [{ unitId: api, files: ["src/a.ts"] }]);
  });

  test("Open unit round is not clean", async () => {
    await round(unit, [], false);
    expect((await h.service.unitReviews.ofChange(CHANGE)).get(api)).toEqual({
      latestClean: false,
      openFindings: 0,
    });
  });

  test("a completed round with no finding is clean; an open finding is not", async () => {
    await round(unit);
    expect((await h.service.unitReviews.ofChange(CHANGE)).get(api)).toEqual({
      latestClean: true,
      openFindings: 0,
    });
    await round(unit, [findingItem()]);
    expect((await h.service.unitReviews.ofChange(CHANGE)).get(api)).toEqual({
      latestClean: false,
      openFindings: 1,
    });
  });

  test("Cancelled unit round leaves the earlier result", async () => {
    await round(unit);
    const { round: second } = await round(unit, [], false);
    must(await h.service.cancelRound(second.id, "stopped"));
    expect((await h.service.unitReviews.ofChange(CHANGE)).get(api)).toEqual({
      latestClean: true,
      openFindings: 0,
    });
  });

  test("a unit with only a cancelled round has no result but keeps its open findings", async () => {
    const { round: r } = await round(unit, [findingItem()], false);
    must(await h.service.cancelRound(r.id, "stopped"));
    expect((await h.service.unitReviews.ofChange(CHANGE)).get(api)).toEqual({
      latestClean: undefined,
      openFindings: 1,
    });
  });

  test("Whole-change finding reopens the unit", async () => {
    await round({}, [findingItem({ location: { kind: "file", path: "src/a.ts" } })]);
    const reviews = await h.service.unitReviews.ofChange(CHANGE);
    expect(reviews.get(api)).toEqual({ latestClean: undefined, openFindings: 1 });
  });

  test("a change without unit rounds reports nothing", async () => {
    expect((await h.service.unitReviews.ofChange(CHANGE)).size).toBe(0);
  });
});

describe("findingsReportInUnit", () => {
  const phaseQuery = { changeId: CHANGE, phaseId: "review" };

  test("Unit sees a finding of its own transaction", async () => {
    const report = await transact(h.store.db, h.clock, async (unit) => {
      const repo = unitRepo(h.deps, unit);
      const r = roundOf("in-unit");
      await repo.insertRound(r);
      await repo.insertFindings([findingOf("in-unit-finding", r)]);
      return findingsReportInUnit(h.deps, unit, phaseQuery);
    });
    expect(report.value.ran).toBe(true);
    expect(report.value.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: idOf("finding", "in-unit-finding"), open: true }),
      ]),
    );
  });

  test("Same report as the adapter", async () => {
    const { ids } = await round({}, [findingItem(), findingItem({ title: "Other" })]);
    must(
      await h.service.closeFindings(CHANGE, [
        { findingId: ids[0], kind: "rejected", reason: "not real" },
        { findingId: ids[1], kind: "rejected", reason: "not real" },
      ]),
    );
    const { round: running } = await round({}, [], false);
    const { value } = await transact(h.store.db, h.clock, (unit) =>
      findingsReportInUnit({ repos: h.deps.repos }, unit, phaseQuery),
    );
    const adapter = await h.service.reviewFindings.ofPhase({
      ...phaseQuery,
      iteration: 1,
      review: "plan",
    });
    expect(value.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: ids[0], disposition: "rejected", open: false }),
        expect.objectContaining({ id: `round:${running.id}`, open: true }),
      ]),
    );
    expect(value).toEqual(adapter);
  });
});
