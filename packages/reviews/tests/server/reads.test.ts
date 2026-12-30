import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import type { KyselyPlugin } from "kysely";
import type { Disposition, Finding } from "../../src/domain/finding.ts";
import type { Round } from "../../src/domain/round.ts";
import { CHANGE, findingOf, PROJECT, roundOf } from "../testing/builders.ts";
import { createReviewsService } from "../../src/server/reviews-service.ts";
import { changeFact, setupReviews, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupReviews();
});
afterEach(() => h.dispose());

const C9 = idOf("change", "c9");
const C11 = idOf("change", "c11");
const C12 = idOf("change", "c12");
const S1 = idOf("shaping", "sh-1");
const S2 = idOf("shaping", "sh-2");
const AT = "2026-12-25T10:00:00.000Z";
const base = { reason: "later", by: "user" as const, at: AT };

type Maker = (round: Round) => Finding;

async function seedRound(...makers: Maker[]) {
  const round = roundOf("r1", { state: "completed" });
  await h.repo().insertRound(round);
  await h.repo().insertFindings(makers.map((make) => make(round)));
}

const closed =
  (id: string, d: Disposition): Maker =>
  (round) =>
    findingOf(id, round, { disposition: d });

describe("listFindings", () => {
  test("One read for the Ship gate: fixed query count", async () => {
    const counts: number[] = [];
    for (const n of [1, 3, 50]) {
      const local = await setupReviews();
      const round = roundOf("r1");
      await local.repo().insertRound(round);
      await local
        .repo()
        .insertFindings(Array.from({ length: n }, (_, i) => findingOf(`f${i}`, round)));
      let queries = 0;
      const plugin: KyselyPlugin = {
        transformQuery: (a) => {
          if (a.node.kind === "SelectQueryNode") queries += 1;
          return a.node;
        },
        transformResult: async (a) => a.result,
      };
      const service = createReviewsService({ ...local.deps, db: local.deps.db.withPlugin(plugin) });
      const views = await service.listFindings(CHANGE);
      expect(views[0]?.findings).toHaveLength(n);
      counts.push(queries);
      await local.dispose();
    }
    expect(new Set(counts).size).toBe(1);
  });

  test("rounds with findings, verdicts latest first, disputed and rebuttals", async () => {
    const r1 = roundOf("r1", { state: "completed" });
    const r2 = roundOf("r2", { number: 2, openedAt: new Date(2_000) });
    await h.repo().insertRound(r1);
    await h.repo().insertRound(r2);
    const v = (verdict: "confirmed" | "refuted" | "unclear", reason: string) => ({
      verdict,
      reason,
      sessionId: idOf("session", "s-v"),
      at: AT,
    });
    await h
      .repo()
      .insertFindings([
        findingOf("f1", r1, { verdicts: [v("confirmed", "a"), v("refuted", "b")] }),
        findingOf("f2", r1, { rebuttals: [{ evidence: "e", at: AT }] }),
        findingOf("f3", r2, { verdicts: [v("refuted", "c"), v("unclear", "d")] }),
        findingOf("f4", r2, { verdicts: [v("unclear", "e")] }),
      ]);
    const views = await h.service.listFindings(CHANGE);
    expect(views.map((r) => r.id)).toEqual([r1.id, r2.id]);
    expect(views[0]?.findings.map((f) => f.id)).toEqual([
      idOf("finding", "f1"),
      idOf("finding", "f2"),
    ]);
    expect(views[0]?.findings[0]).toMatchObject({
      disputed: true,
      verdicts: [{ reason: "b" }, { reason: "a" }],
    });
    expect(views[0]?.findings[1]).toMatchObject({
      disputed: false,
      rebuttals: [{ evidence: "e" }],
    });
    expect(views[1]?.findings.map((f) => f.disputed)).toEqual([false, false]);
  });

  test("an unknown change gives an empty list", async () => {
    expect(await h.service.listFindings(idOf("change", "nope"))).toEqual([]);
  });
});

describe("listDeferredFindings", () => {
  const change = (id: ChangeId, patch: Parameters<typeof changeFact>[0] = {}) =>
    h.changes.set(changeFact({ id, name: `n-${id}`, ...patch }));

  test("Who owns it and when", async () => {
    change(C9, {
      phase: { id: "build", kind: "build", iteration: 1, checks: [] },
      status: "active",
      priority: "high",
    });
    h.shapings.set(PROJECT, [{ id: S1, title: "Shape it", status: "discussing", changeIds: [] }]);
    await seedRound(
      closed("f1", { ...base, kind: "moved-to-change", changeId: C9 }),
      closed("f2", { ...base, kind: "needs-shaping", shapingId: S1 }),
    );
    const rows = await h.service.listDeferredFindings(PROJECT);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      findingId: idOf("finding", "f1"),
      originChangeId: CHANGE,
      reason: "later",
      handoffLost: false,
      target: {
        kind: "change",
        changeId: C9,
        status: "active",
        phaseId: "build",
        priority: "high",
      },
    });
    expect(rows[1]).toMatchObject({
      handoffLost: false,
      target: { kind: "shaping", title: "Shape it", status: "discussing", changes: [] },
    });
    expect(h.changes.ofProjectCalls).toBe(1);
    expect(h.shapings.ofProjectCalls).toBe(1);
  });

  test("Lost hand-off is flagged", async () => {
    change(C9, { stage: "closed", closeOutcome: "abandoned" });
    await seedRound(closed("f1", { ...base, kind: "moved-to-change", changeId: C9 }));
    const rows = await h.service.listDeferredFindings(PROJECT);
    expect(rows).toMatchObject([{ handoffLost: true }]);
  });

  test("Shaping outcomes", async () => {
    change(C11, { stage: "started" });
    change(C12, { stage: "started" });
    h.shapings.set(PROJECT, [
      { id: S1, title: "A", status: "approved", changeIds: [C11, C12] },
      { id: S2, title: "B", status: "declined", changeIds: [] },
    ]);
    await seedRound(
      closed("f2", { ...base, kind: "needs-shaping", shapingId: S1 }),
      closed("f3", { ...base, kind: "needs-shaping", shapingId: S2 }),
    );
    const first = await h.service.listDeferredFindings(PROJECT);
    expect(first).toHaveLength(2);
    expect(first[0]?.target).toMatchObject({
      kind: "shaping",
      changes: [{ changeId: C11 }, { changeId: C12 }],
    });
    expect(first[0]?.handoffLost).toBe(false);
    expect(first[1]).toMatchObject({ handoffLost: true });

    change(C11, { stage: "closed", closeOutcome: "merged" });
    change(C12, { stage: "closed", closeOutcome: "abandoned" });
    const after = await h.service.listDeferredFindings(PROJECT);
    expect(after.map((r) => r.findingId)).toEqual([idOf("finding", "f3")]);
    expect(after[0]?.handoffLost).toBe(true);
  });

  test("every created change abandoned flags the Shaping as lost", async () => {
    change(C11, { stage: "closed", closeOutcome: "abandoned" });
    h.shapings.set(PROJECT, [{ id: S1, title: "A", status: "approved", changeIds: [C11] }]);
    await seedRound(closed("f2", { ...base, kind: "needs-shaping", shapingId: S1 }));
    expect(await h.service.listDeferredFindings(PROJECT)).toMatchObject([{ handoffLost: true }]);
  });

  test("Merged target drops the row", async () => {
    change(C9, { stage: "closed", closeOutcome: "merged" });
    await seedRound(closed("f1", { ...base, kind: "new-change", changeId: C9 }));
    expect(await h.service.listDeferredFindings(PROJECT)).toEqual([]);
  });
});

describe("incomingFindings", () => {
  test("lists findings moved or turned into a change targeting it", async () => {
    await seedRound(
      closed("f1", { ...base, kind: "moved-to-change", changeId: C9 }),
      closed("f2", { ...base, kind: "new-change", changeId: C9 }),
      closed("f3", { ...base, kind: "new-change", changeId: C12 }),
      (round) => findingOf("f4", round),
    );
    const incoming = await h.service.incomingFindings(C9);
    expect(incoming.map((f) => f.findingId)).toEqual([
      idOf("finding", "f1"),
      idOf("finding", "f2"),
    ]);
    expect(incoming[0]).toEqual({
      findingId: idOf("finding", "f1"),
      title: "Finding f1",
      severity: "major",
      location: "src/a.ts:3",
      evidence: "it breaks",
      fix: "fix it",
      originChangeId: CHANGE,
      reason: "later",
    });
  });
});

describe("findings of a main session", () => {
  const S9 = idOf("session", "s-9");
  const moved = () =>
    seedRound(
      closed("f1", { ...base, kind: "moved-to-change", changeId: C9 }),
      closed("f2", { ...base, kind: "moved-to-change", changeId: C9 }),
    );
  const ids = async () => (await h.service.findingsForContext(C9)).map((f) => String(f.findingId));
  const held = (key: string) =>
    h.handoff.enqueue({ projectId: PROJECT, sessionId: S9, key, text: "t" });

  test("a new context lists every finding of a change without a session", async () => {
    await moved();
    expect(await ids()).toEqual(["f1", "f2"]);
  });

  test("a new context leaves out the findings whose handoff the session holds", async () => {
    await moved();
    h.handoff.setSession(C9, S9);
    await held("finding:f1:handoff");
    expect(await ids()).toEqual(["f2"]);
  });

  test("handing over enqueues only what neither the context nor a handoff holds", async () => {
    await moved();
    h.changes.set(changeFact({ id: C9 }));
    h.handoff.setSession(C9, S9);
    h.handoff.setContext(C9, `## Incoming findings\n\n- t (from change ${CHANGE}, f2): later`);
    await h.service.handOverIncoming(C9);
    await h.service.handOverIncoming(C9);
    expect(h.handoff.enqueued.map((e) => e.key)).toEqual(["finding:f1:handoff"]);
  });
});

describe("unknown targets", () => {
  test("Unknown target is listed as lost", async () => {
    h.shapings.set(PROJECT, []);
    await seedRound(
      closed("f1", { ...base, kind: "moved-to-change", changeId: C9 }),
      closed("f2", { ...base, kind: "needs-shaping", shapingId: S1 }),
    );
    const rows = await h.service.listDeferredFindings(PROJECT);
    expect(rows).toMatchObject([
      {
        findingId: idOf("finding", "f1"),
        handoffLost: true,
        target: { kind: "change", changeId: C9 },
      },
      {
        findingId: idOf("finding", "f2"),
        handoffLost: true,
        target: { kind: "shaping", shapingId: S1 },
      },
    ]);
  });
});
