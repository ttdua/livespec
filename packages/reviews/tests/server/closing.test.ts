import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type FindingId } from "@livespec/contracts";
import { sql } from "kysely";
import { evaluatePhase } from "../../src/domain/clean.ts";
import { CHANGE, PROJECT } from "../testing/builders.ts";
import {
  changeFact,
  decisionInput,
  findingItem,
  must,
  OTHER_PROJECT,
  setupReviews,
  type Harness,
} from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupReviews();
});
afterEach(() => h.dispose());

const C9 = idOf("change", "c9");
const S9 = idOf("session", "s-9");

async function findings(...items: unknown[]) {
  const round = must(await h.open());
  const added = must(await h.service.submitFindings(round.id, items));
  return { round, ids: added.accepted.map((f) => f.id) };
}

async function stored(id: FindingId | undefined) {
  if (id === undefined) throw new Error("no finding");
  const f = await h.repo().getFinding(id);
  if (f === undefined) throw new Error(`finding ${id} is not stored`);
  return f;
}

const codes = (answer: { refused: { code: string }[] }) => answer.refused.map((r) => r.code);

describe("closeFindings", () => {
  test("Refusals per rule", async () => {
    h.changes.set(changeFact({ id: C9, stage: "closed", closeOutcome: "merged" }));
    const { ids } = await findings(findingItem(), findingItem(), findingItem(), findingItem());
    const answer = must(
      await h.service.closeFindings(CHANGE, [
        { findingId: ids[0], kind: "rejected", reason: "" },
        { findingId: ids[1], kind: "moved-to-change", changeId: C9, reason: "later" },
        { findingId: ids[2], kind: "fixed" },
        { findingId: ids[3], kind: "new-change", reason: "x" },
      ]),
    );
    expect(codes(answer)).toEqual([
      "invalid-disposition",
      "target-not-open",
      "invalid-disposition",
      "user-decision-required",
    ]);
    const all = await h.repo().findingsOfChange(CHANGE);
    expect(all.every((f) => f.disposition === undefined)).toBe(true);
    expect(h.versions()).toEqual([1, 2]);
  });

  test("Bad link targets are refused", async () => {
    h.changes.set(changeFact({ id: C9, projectId: OTHER_PROJECT }));
    const { ids } = await findings(findingItem());
    const move = (changeId: string) => ({
      findingId: ids[0],
      kind: "moved-to-change",
      changeId,
      reason: "r",
    });
    const answer = must(
      await h.service.closeFindings(CHANGE, [move("ghost"), move(CHANGE), move(C9)]),
    );
    expect(codes(answer)).toEqual(["target-not-open", "invalid-target", "invalid-target"]);
    expect((await stored(ids[0])).disposition).toBeUndefined();
  });

  test("unknown, foreign and already closed findings are refused per item", async () => {
    const { ids } = await findings(findingItem());
    const rejected = { findingId: ids[0], kind: "rejected", reason: "dup" };
    const answer = must(
      await h.service.closeFindings(CHANGE, [
        { findingId: "f9", kind: "rejected", reason: "x" },
        rejected,
        rejected,
        "not-an-object",
      ]),
    );
    expect(codes(answer)).toEqual(["finding-not-found", "finding-closed", "finding-not-found"]);
    expect(answer.refused.map((r) => r.index)).toEqual([0, 2, 3]);
    const foreign = must(await h.service.closeFindings(C9, [rejected]));
    expect(codes(foreign)).toEqual(["finding-not-found"]);
  });

  test("Fixed needs a green Verify after the commit", async () => {
    const { ids } = await findings(findingItem());
    const fixed = { findingId: ids[0], kind: "fixed", evidence: { commit: "c2" } };
    expect(codes(must(await h.service.closeFindings(CHANGE, [fixed])))).toEqual([
      "fix-not-verified",
    ]);
    h.fixEvidence.setCommitVerified(CHANGE, "c2", true);
    const answer = must(await h.service.closeFindings(CHANGE, [fixed]));
    expect(answer.accepted[0]?.disposition).toEqual({
      kind: "fixed",
      evidence: { commit: "c2" },
      reason: "",
      by: "agent",
      at: "2026-12-25T10:00:00.000Z",
    });
    expect(answer.accepted[0]?.itemVersion).toBe(2);
  });

  test("Revised spec item fixes a spec finding", async () => {
    h.fixEvidence.setRefVersion(PROJECT, "ref:req/r-3", 2);
    const { ids } = await findings(
      findingItem({ location: { kind: "reference", ref: "ref:req/r-3" } }),
    );
    h.fixEvidence.setRefVersion(PROJECT, "ref:req/r-3", 3);
    const at = (version: number) => ({
      findingId: ids[0],
      kind: "fixed",
      evidence: { ref: "ref:req/r-3", version },
    });
    const answer = must(await h.service.closeFindings(CHANGE, [at(2), at(3)]));
    expect(codes(answer)).toEqual(["fix-not-verified"]);
    expect((await stored(ids[0])).disposition).toMatchObject({
      kind: "fixed",
      evidence: { ref: "ref:req/r-3", version: 3 },
    });
  });

  test("Advisory reviewer findings must be closed", async () => {
    const round = must(await h.open({ advisory: true }));
    const added = must(
      await h.service.submitFindings(round.id, [findingItem({ severity: "nit" })]),
    );
    must(await h.service.completeReview(round.id));
    const blocked = await h.open();
    expect(!blocked.ok && blocked.error.code).toBe("previous-round-open-findings");
    const phase = { id: "review", checks: [] };
    const issues = evaluatePhase({
      phase,
      iteration: 1,
      rounds: await h.repo().roundsOfChange(CHANGE),
      findings: await h.repo().findingsOfChange(CHANGE),
      head: "abc1",
    });
    expect(issues.map((i) => i.code)).toEqual(["open-finding"]);
    const findingId = added.accepted[0]?.id;
    must(await h.service.closeFindings(CHANGE, [{ findingId, kind: "rejected", reason: "style" }]));
    expect(must(await h.open()).number).toBe(2);
  });

  test("Linked to an open change without approval", async () => {
    h.changes.set(changeFact({ id: C9, stage: "not-started" }));
    const { ids } = await findings(findingItem());
    const reason = "c9 rewrites the limiter";
    const answer = must(
      await h.service.closeFindings(CHANGE, [
        { findingId: ids[0], kind: "moved-to-change", changeId: C9, reason },
      ]),
    );
    expect(answer.accepted[0]?.disposition).toMatchObject({
      kind: "moved-to-change",
      changeId: C9,
      reason,
    });
    expect(h.decisions.opened).toEqual([]);
    expect(h.handoff.enqueued).toEqual([]);
    expect((await h.repo().incoming(C9)).map((f) => f.id)).toEqual(ids);
  });

  test("Fixed while the decision is pending", async () => {
    const { ids } = await findings(findingItem());
    const f1 = await stored(ids[0]);
    const requestId = idOf("request", "q1");
    const decision = {
      n: 1,
      requestId,
      reason: "r",
      changeName: "later",
      shapingTitle: "Later",
      state: "pending" as const,
    };
    await h.repo().updateFinding({ ...f1, decisions: [decision] });
    const reject = { findingId: f1.id, kind: "rejected", reason: "x" };
    expect(codes(must(await h.service.closeFindings(CHANGE, [reject])))).toEqual([
      "decision-pending",
    ]);
    expect(h.decisions.withdrawn).toEqual([]);
    h.fixEvidence.setCommitVerified(CHANGE, "c2", true);
    const fixed = { findingId: f1.id, kind: "fixed", evidence: { commit: "c2" } };
    must(await h.service.closeFindings(CHANGE, [fixed]));
    expect(h.decisions.withdrawn).toEqual([{ id: requestId, reason: expect.any(String) }]);
    expect((await stored(f1.id)).disposition?.kind).toBe("fixed");
  });

  async function fixBothWithOneDecision() {
    const { ids } = await findings(findingItem(), findingItem());
    const f1 = await stored(ids[0]);
    must(await h.service.requestFindingDecision(f1.id, decisionInput()));
    h.fixEvidence.setCommitVerified(CHANGE, "c2", true);
    const items = ids.map((findingId) => ({
      findingId,
      kind: "fixed",
      evidence: { commit: "c2" },
    }));
    return { ids, items };
  }

  test("Failed withdrawal closes nothing", async () => {
    const { ids, items } = await fixBothWithOneDecision();
    const real = h.decisions.withdraw.bind(h.decisions);
    h.decisions.withdraw = async () => {
      throw new Error("down");
    };
    const published = h.bus.published.length;
    await expect(h.service.closeFindings(CHANGE, items)).rejects.toThrow("down");
    for (const id of ids) expect((await stored(id)).disposition).toBeUndefined();
    expect(h.bus.published).toHaveLength(published);
    h.decisions.withdraw = real;
    expect(must(await h.service.closeFindings(CHANGE, items)).accepted).toHaveLength(2);
    expect(h.decisions.withdrawn).toHaveLength(1);
  });

  test("Failed disposition keeps the request", async () => {
    const { ids, items } = await fixBothWithOneDecision();
    await sql`create trigger fail_write before insert on review_version begin select raise(abort, 'boom'); end`.execute(
      h.store.db,
    );
    await expect(h.service.closeFindings(CHANGE, items)).rejects.toThrow("boom");
    expect((await stored(ids[0])).disposition).toBeUndefined();
    expect(h.decisions.withdrawn).toEqual([]);
  });

  test("A refused item does not stop a withdrawal", async () => {
    const { ids, items } = await fixBothWithOneDecision();
    const answer = must(
      await h.service.closeFindings(CHANGE, [items[0], { findingId: ids[1], kind: "rejected" }]),
    );
    expect(answer.accepted.map((f) => f.id)).toEqual(ids.slice(0, 1));
    expect(codes(answer)).toEqual(["invalid-disposition"]);
    expect(h.decisions.withdrawn).toHaveLength(1);
  });

  test("Linked to a running change", async () => {
    h.changes.set(changeFact({ id: C9, mainSession: S9 }));
    h.handoff.setContextDelivered(C9, true);
    const { ids } = await findings(findingItem());
    must(
      await h.service.closeFindings(CHANGE, [
        { findingId: ids[0], kind: "moved-to-change", changeId: C9, reason: "c9 owns it" },
      ]),
    );
    expect(h.handoff.enqueued).toEqual([
      {
        projectId: PROJECT,
        sessionId: S9,
        key: `finding:${ids[0]}:handoff`,
        text: expect.stringContaining("Missing guard"),
      },
    ]);
    expect((await h.repo().incoming(C9)).map((f) => f.id)).toEqual(ids);
  });

  test("no handoff while the context Input is not yet enqueued", async () => {
    h.changes.set(changeFact({ id: C9, mainSession: S9 }));
    const { ids } = await findings(findingItem());
    must(
      await h.service.closeFindings(CHANGE, [
        { findingId: ids[0], kind: "moved-to-change", changeId: C9, reason: "later" },
      ]),
    );
    expect(h.handoff.enqueued).toEqual([]);
  });

  test("Failed handoff keeps the disposition", async () => {
    h.changes.set(changeFact({ id: C9, mainSession: S9 }));
    h.handoff.setContextDelivered(C9, true);
    h.handoff.setFailing(true);
    const { ids } = await findings(findingItem());
    const answer = must(
      await h.service.closeFindings(CHANGE, [
        { findingId: ids[0], kind: "moved-to-change", changeId: C9, reason: "c9 owns it" },
      ]),
    );
    expect(answer.accepted).toHaveLength(1);
    expect((await stored(ids[0])).disposition?.kind).toBe("moved-to-change");
    const warning = h.logger.logs.find((l) => l.level === "warn");
    expect(warning?.fields).toMatchObject({ findingId: ids[0] });
  });

  test("a batch is one transaction with one version", async () => {
    const { ids } = await findings(findingItem(), findingItem());
    const answer = must(
      await h.service.closeFindings(
        CHANGE,
        ids.map((findingId) => ({ findingId, kind: "rejected", reason: "dup" })),
      ),
    );
    expect(answer.accepted).toHaveLength(2);
    expect(h.versions()).toEqual([1, 2, 3]);
    expect(
      h.tracer.spans.find((s) => s.name === "reviews.closeFindings")?.attributes,
    ).toMatchObject({ "change.id": CHANGE });
  });
});

describe("closeFindings input limits", () => {
  test("more than 100 items are refused and nothing is stored", async () => {
    const { ids } = await findings(findingItem());
    const item = { findingId: ids[0], kind: "rejected", reason: "dup" };
    const refused = await h.service.closeFindings(
      CHANGE,
      Array.from({ length: 101 }, () => item),
    );
    expect(!refused.ok && refused.error.code).toBe("batch-too-large");
    expect((await stored(ids[0])).disposition).toBeUndefined();
  });

  test("a disposition reason over 20 000 characters is refused for its item", async () => {
    const { ids } = await findings(findingItem(), findingItem());
    const answer = must(
      await h.service.closeFindings(CHANGE, [
        { findingId: ids[0], kind: "rejected", reason: "r".repeat(20_001) },
        { findingId: ids[1], kind: "rejected", reason: "r".repeat(20_000) },
      ]),
    );
    expect(answer.refused).toEqual([
      {
        index: 0,
        code: "invalid-disposition",
        issues: [{ path: "reason", message: expect.any(String) }],
      },
    ]);
    expect(answer.accepted).toHaveLength(1);
  });

  test("fix evidence is gathered one item after another", async () => {
    const { ids } = await findings(findingItem(), findingItem(), findingItem());
    let running = 0;
    let peak = 0;
    const verify = h.fixEvidence.commitVerified.bind(h.fixEvidence);
    h.fixEvidence.commitVerified = async (...args) => {
      running += 1;
      peak = Math.max(peak, running);
      await Promise.resolve();
      await Promise.resolve();
      running -= 1;
      return verify(...args);
    };
    await h.service.closeFindings(
      CHANGE,
      ids.map((findingId) => ({ findingId, kind: "fixed", evidence: { commit: "c2" } })),
    );
    expect(peak).toBe(1);
  });
});
