import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type FindingId } from "@livespec/contracts";
import { sql } from "kysely";
import { CHANGE, PROJECT } from "../testing/builders.ts";
import { decisionInput, findingItem, must, setupReviews, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupReviews();
});
afterEach(() => h.dispose());

async function oneFinding(): Promise<FindingId> {
  const round = must(await h.open());
  const added = must(await h.service.submitFindings(round.id, [findingItem()]));
  const id = added.accepted[0]?.id;
  if (id === undefined) throw new Error("no finding");
  return id;
}

const codeOf = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);

describe("requestFindingDecision", () => {
  test("Unhandled finding goes to the user", async () => {
    const f1 = await oneFinding();
    const decision = must(await h.service.requestFindingDecision(f1, decisionInput()));
    expect(h.decisions.opened).toHaveLength(1);
    const opened = h.decisions.opened[0];
    expect(opened).toMatchObject({
      projectId: PROJECT,
      changeId: CHANGE,
      findingRef: `ref:finding/${f1}@1`,
      title: "Missing guard",
      reason: "outside the rate-limit scope",
      recommended: "new-change",
      key: `finding:${f1}:decision:1`,
    });
    expect(Object.keys(opened?.consequences ?? {})).toEqual([
      "fix-here",
      "new-change",
      "shaping",
      "skip",
    ]);
    expect(decision).toEqual({
      n: 1,
      requestId: opened?.id ?? idOf("request", "none"),
      reason: "outside the rate-limit scope",
      changeName: "limit-later",
      shapingTitle: "Limit later",
      state: "pending",
    });
    const stored = await h.repo().getFinding(f1);
    expect(stored?.disposition).toBeUndefined();
    expect(stored?.decisions).toEqual([decision]);
    expect(h.versions()).toEqual([1, 2, 3]);
    expect(h.tracer.spans.map((s) => s.name)).toContain("reviews.requestFindingDecision");
  });

  test("Pending decision is not repeated", async () => {
    const f1 = await oneFinding();
    must(await h.service.requestFindingDecision(f1, decisionInput()));
    expect(codeOf(await h.service.requestFindingDecision(f1, decisionInput()))).toBe(
      "decision-pending",
    );
    expect(h.decisions.opened).toHaveLength(1);
  });

  test("Refused decision opens nothing", async () => {
    const f1 = await oneFinding();
    must(await h.service.closeFindings(CHANGE, [{ findingId: f1, kind: "rejected", reason: "x" }]));
    expect(codeOf(await h.service.requestFindingDecision(f1, decisionInput()))).toBe(
      "finding-closed",
    );
    expect(h.decisions.opened).toEqual([]);
  });

  test("A finding closed just before the transaction opens nothing", async () => {
    const f1 = await oneFinding();
    const realTransact = h.reviewRequests.transact.bind(h.reviewRequests);
    h.reviewRequests.transact = async (work) => {
      h.reviewRequests.transact = realTransact;
      must(
        await h.service.closeFindings(CHANGE, [{ findingId: f1, kind: "rejected", reason: "x" }]),
      );
      return realTransact(work);
    };
    expect(codeOf(await h.service.requestFindingDecision(f1, decisionInput()))).toBe(
      "finding-closed",
    );
    expect(h.decisions.opened).toEqual([]);
    expect((await h.repo().getFinding(f1))?.decisions).toEqual([]);
  });

  test("an unknown finding is refused with finding-not-found", async () => {
    const missing = idOf("finding", "nope");
    expect(codeOf(await h.service.requestFindingDecision(missing, decisionInput()))).toBe(
      "finding-not-found",
    );
  });

  test("an invalid name, empty reason or missing consequence is invalid-decision", async () => {
    const f1 = await oneFinding();
    for (const patch of [
      { changeName: "Limit Later" },
      { changeName: "x".repeat(42) },
      { reason: "  " },
      { shapingTitle: "" },
      { consequences: { "fix-here": "a", "new-change": "b", shaping: "c" } },
      { recommended: "maybe" },
    ]) {
      expect(codeOf(await h.service.requestFindingDecision(f1, decisionInput(patch)))).toBe(
        "invalid-decision",
      );
    }
    expect(h.decisions.opened).toEqual([]);
  });

  test("a refused request is decision-unavailable and stores nothing", async () => {
    const f1 = await oneFinding();
    h.decisions.setRefusal("evidence does not resolve");
    const versions = h.versions();
    expect(codeOf(await h.service.requestFindingDecision(f1, decisionInput()))).toBe(
      "decision-unavailable",
    );
    expect((await h.repo().getFinding(f1))?.decisions).toEqual([]);
    expect(h.versions()).toEqual(versions);
  });

  test("Failed decision leaves no request", async () => {
    const f1 = await oneFinding();
    await sql`create trigger fail_write before insert on review_version begin select raise(abort, 'boom'); end`.execute(
      h.store.db,
    );
    const published = h.bus.published.length;
    await expect(h.service.requestFindingDecision(f1, decisionInput())).rejects.toThrow("boom");
    expect(h.decisions.opened).toEqual([]);
    expect((await h.repo().getFinding(f1))?.decisions).toEqual([]);
    expect(h.bus.published).toHaveLength(published);
    await sql`drop trigger fail_write`.execute(h.store.db);
    must(await h.service.requestFindingDecision(f1, decisionInput()));
    expect(h.decisions.opened).toHaveLength(1);
  });

  test("Failed request leaves no decision", async () => {
    const f1 = await oneFinding();
    h.decisions.open = async () => {
      throw new Error("down");
    };
    await expect(h.service.requestFindingDecision(f1, decisionInput())).rejects.toThrow("down");
    expect((await h.repo().getFinding(f1))?.decisions).toEqual([]);
  });

  test("Orphaned decision request is taken over", async () => {
    const f1 = await oneFinding();
    const orphan = must(
      await h.decisions.open({
        projectId: PROJECT,
        changeId: CHANGE,
        findingRef: `ref:finding/${f1}@1`,
        title: "Missing guard",
        reason: "r",
        consequences: { "fix-here": "a", "new-change": "b", shaping: "c", skip: "d" },
        key: `finding:${f1}:decision:1`,
      }),
    );
    const decision = must(await h.service.requestFindingDecision(f1, decisionInput()));
    expect(decision.requestId).toBe(orphan);
    expect(h.decisions.opened).toHaveLength(1);
  });

  test("after a withdrawal the next decision gets number 2", async () => {
    const f1 = await oneFinding();
    const first = must(await h.service.requestFindingDecision(f1, decisionInput()));
    await h.decisions.withdraw(first.requestId, "change abandoned");
    await h.service.resumeDecisions();
    const second = must(await h.service.requestFindingDecision(f1, decisionInput()));
    expect(second.n).toBe(2);
    expect(h.decisions.opened.map((o) => o.key)).toEqual([
      `finding:${f1}:decision:1`,
      `finding:${f1}:decision:2`,
    ]);
  });
});
