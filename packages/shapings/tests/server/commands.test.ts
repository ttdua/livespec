import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { systemIdGenerator } from "@livespec/contracts/system";
import { migrateToLatest, openStore, storeMigrations } from "@livespec/store";
import { shapingFakesMigrations, type FakeDb } from "../fakes/index.ts";
import type { ShapingSource } from "../../src/domain/shaping.ts";
import { shapingsMigrations } from "../../src/store/index.ts";
import { failOn } from "../testing/fail-on.ts";
import {
  P1,
  P2,
  PIN,
  type Res,
  approveReview,
  brief,
  codeOf,
  inReview,
  issue,
  must,
  newShaping,
  open,
  present,
  proposed,
  requestReviewChanges,
  setupShapings,
  stateOf,
  type Harness,
} from "./test-support.ts";
import { createShapingsService } from "../../src/server/shapings-service.ts";

let h: Harness | undefined;
afterEach(async () => {
  await h?.dispose();
  h = undefined;
});

const setup = async (limit = 5, pin = true) => {
  h = await setupShapings({ limit });
  if (!pin) h.pins.set(P1, "pack-not-installed");
  return h;
};
const finding = (claim = "c") => ({
  claim,
  status: "confirmed",
  evidence: [{ kind: "file", path: "a.ts", line: 1 }],
});
const kinds = async (hh: Harness, id: Parameters<Harness["service"]["timeline"]>[0]) =>
  (await hh.service.timeline(id)).map((s) => s.kind);

describe("open", () => {
  test("open from issues", async () => {
    const hh = await setup();
    const s = must(
      await hh.service.open(
        newShaping({ sources: [issue(12, "2026-12-01T10:00Z"), issue(15)] }),
        "agent",
      ),
    );
    const detail = must(await hh.service.get(s.id));
    expect(detail.sources.map((x) => x.kind === "issue" && x.number)).toEqual([12, 15]);
    expect(await kinds(hh, s.id)).toEqual(["opened", "activated"]);
    expect(hh.eventTypes()).toEqual(["shaping.opened", "shaping.activated"]);
  });

  test("open from a routed message", async () => {
    const hh = await setup();
    const s = await open(hh, { sources: [{ kind: "message", messageId: "m-7", version: "1" }] });
    expect(must(await hh.service.get(s.id)).sources).toEqual([
      { kind: "message", messageId: "m-7", version: "1" },
    ]);
  });

  test("repeated idempotency key", async () => {
    const hh = await setup();
    const a = await open(hh, { key: "route:m-7" });
    const b = must(
      await hh.service.open(newShaping({ key: "route:m-7", title: "Other" }), "agent"),
    );
    expect(b.id).toBe(a.id);
    expect(await hh.service.listShapings(P1)).toHaveLength(1);
    expect(hh.eventTypes().filter((t) => t === "shaping.opened")).toHaveLength(1);
  });

  test("invalid input stores nothing", async () => {
    const hh = await setup();
    expect(
      codeOf(await hh.service.open({ projectId: "p1", title: "", sources: [] }, "agent")),
    ).toBe("invalid-shaping");
    expect(await hh.service.listShapings(P1)).toEqual([]);
  });

  test("pin failures store nothing", async () => {
    const hh = await setup(5, false);
    expect(codeOf(await hh.service.open(newShaping(), "agent"))).toBe("pack-not-installed");
    hh.pins.set(P1, "project-not-found");
    expect(codeOf(await hh.service.open(newShaping(), "agent"))).toBe("project-not-found");
    expect(await hh.service.listShapings(P1)).toEqual([]);
    expect(hh.bus.published).toEqual([]);
  });

  test("a later pack switch does not change the pin", async () => {
    const hh = await setup();
    const s = await open(hh);
    must(await hh.service.decline(s.id, "dup", "user"));
    hh.pins.set(P1, { packId: "other", versionId: "v9", number: 9 });
    expect(must(await hh.service.get(s.id)).pin).toEqual({
      packId: "agent-skills",
      versionId: "v2",
      number: 2,
    });
  });
});

describe("the active limit", () => {
  test("the third Shaping is queued", async () => {
    const hh = await setup(2);
    const a = await open(hh);
    const b = await open(hh);
    const c = await open(hh);
    expect(await kinds(hh, a.id)).toContain("activated");
    expect(await kinds(hh, c.id)).toEqual(["opened"]);
    expect(b.state.stage).toBe("active");
    expect(c.state.stage).toBe("queued");
    expect(hh.eventTypes().filter((t) => t === "shaping.activated")).toHaveLength(2);
  });

  test("two opens at limit 1 in parallel give one active, one queued", async () => {
    const hh = await setup(1);
    const results = await Promise.all([
      hh.service.open(newShaping(), "agent"),
      hh.service.open(newShaping({ title: "Second" }), "agent"),
    ]);
    const stages = results.map((r) => must(r).state.stage).toSorted();
    expect(stages).toEqual(["active", "queued"]);
  });

  test("declining frees a place", async () => {
    const hh = await setup(2);
    const a = await open(hh);
    await open(hh);
    const q = await open(hh);
    const mark = hh.bus.published.length;
    must(await hh.service.decline(a.id, "dup", "user"));
    expect(must(await hh.service.get(q.id)).state.stage).toBe("active");
    expect(hh.eventTypes(mark)).toEqual(["shaping.declined", "shaping.activated"]);
  });

  test("activation rolls back with its decline", async () => {
    const hh = await setup(1);
    const a = await open(hh);
    const q = await open(hh);
    const mark = hh.bus.published.length;
    const failing = await setupFailing(hh);
    await expect(failing.decline(a.id, "dup", "user")).rejects.toThrow("injected");
    expect(hh.eventTypes(mark)).toEqual([]);
    expect(must(await hh.service.get(a.id)).state.stage).toBe("active");
    expect(must(await hh.service.get(q.id)).state.stage).toBe("queued");
    expect(hh.eventTypes().filter((t) => t === "shaping.declined")).toEqual([]);
  });

  test("activation in another project", async () => {
    const hh = await setup(1);
    const a = await open(hh);
    const q = await open(hh, { projectId: P2 });
    const before = [await hh.service.shapingsVersion(P1), await hh.service.shapingsVersion(P2)];
    must(await hh.service.decline(a.id, "dup", "user"));
    expect(must(await hh.service.get(q.id)).state.stage).toBe("active");
    expect([await hh.service.shapingsVersion(P1), await hh.service.shapingsVersion(P2)]).toEqual([
      (before[0] ?? 0) + 1,
      (before[1] ?? 0) + 1,
    ]);
  });

  test("a new Shaping does not overtake a queued one", async () => {
    const hh = await setup(1);
    await open(hh);
    const q = await open(hh);
    hh.limit.set(3);
    const n = await open(hh);
    expect(n.state.stage).toBe("queued");
    expect(await hh.service.activateQueued()).toEqual([q.id, n.id]);
  });

  test("lowering the limit keeps active Shapings", async () => {
    const hh = await setup(2);
    const a = await open(hh);
    const b = await open(hh);
    hh.limit.set(1);
    expect(await hh.service.activateQueued()).toEqual([]);
    expect((await open(hh)).state.stage).toBe("queued");
    expect(
      await Promise.all([a, b].map(async (s) => must(await hh.service.get(s.id)).state.stage)),
    ).toEqual(["active", "active"]);
  });

  test("raising the limit activates queued Shapings", async () => {
    const hh = await setup(1);
    await open(hh);
    const q1 = await open(hh);
    const q2 = await open(hh);
    hh.limit.set(3);
    expect(await hh.service.activateQueued()).toEqual([q1.id, q2.id]);
  });
});

describe("recording", () => {
  test("a new version of an issue is kept and the same source records once", async () => {
    const hh = await setup();
    const s = await open(hh);
    must(await hh.service.addSources(s.id, [issue(12, "v2")], "agent"));
    const v = await hh.service.shapingsVersion(P1);
    const mark = hh.bus.published.length;
    must(await hh.service.addSources(s.id, [issue(12, "v2")], "agent"));
    expect(await hh.service.shapingsVersion(P1)).toBe(v);
    expect(hh.eventTypes(mark)).toEqual([]);
    const detail = must(await hh.service.get(s.id));
    expect(detail.sources.map((x) => x.version)).toEqual(["v2"]);
    expect(await hh.repo().sources(s.id)).toHaveLength(2);
  });

  test("a source that returns to an earlier version", async () => {
    const hh = await setup();
    const s = await open(hh, { sources: [{ ...issue(12, "v1"), content: "first" }] });
    must(await hh.service.addSources(s.id, [{ ...issue(12, "v2"), content: "second" }], "agent"));
    const back = { ...issue(12, "v1"), content: "first" };
    must(await hh.service.addSources(s.id, [back], "agent"));
    expect(must(await hh.service.get(s.id)).sources).toMatchObject([back]);
    const mark = hh.bus.published.length;
    must(await hh.service.addSources(s.id, [back], "agent"));
    expect(hh.eventTypes(mark)).toEqual([]);
    expect((await hh.repo().sources(s.id)).map((x) => x.version)).toEqual(["v1", "v2", "v1"]);
  });

  test("source content and tags are kept", async () => {
    const hh = await setup();
    const extras = { content: "Limit requests per IP", tags: ["backend"] };
    const s = await open(hh, { sources: [{ ...issue(12), ...extras }] });
    expect(must(await hh.service.get(s.id)).sources[0]).toMatchObject(extras);
  });
  test("invalid content and tags are refused and nothing is stored", async () => {
    const hh = await setup();
    const s = await open(hh);
    const bad = { ...issue(13), content: "", tags: ["cooking"] };
    expect(codeOf(await hh.service.addSources(s.id, [bad], "agent"))).toBe("invalid-shaping");
    expect(await hh.repo().sources(s.id)).toHaveLength(1);
  });
  test("same version with other content is skipped", async () => {
    const hh = await setup();
    const s = await open(hh, { sources: [{ ...issue(12), content: "first" }] });
    must(await hh.service.addSources(s.id, [{ ...issue(12), content: "second" }], "agent"));
    expect(await hh.repo().sources(s.id)).toHaveLength(1);
    expect(must(await hh.service.get(s.id)).sources[0]).toMatchObject({ content: "first" });
  });
  test("a new version brings its own content", async () => {
    const hh = await setup();
    const s = await open(hh, { sources: [{ ...issue(12), content: "first" }] });
    must(
      await hh.service.addSources(
        s.id,
        [{ ...issue(12, "v2"), content: "second", tags: ["data"] }],
        "agent",
      ),
    );
    expect(must(await hh.service.get(s.id)).sources[0]).toMatchObject({
      version: "v2",
      content: "second",
      tags: ["data"],
    });
  });

  test("related issues are kept apart from sources", async () => {
    const hh = await setup();
    const s = await open(hh);
    must(
      await hh.service.recordRelatedIssues(
        s.id,
        [{ number: 9, title: "t", state: "open", reason: "same endpoint" }],
        "agent",
      ),
    );
    const detail = must(await hh.service.get(s.id));
    expect(detail.related.map((r) => r.reason)).toEqual(["same endpoint"]);
    expect(detail.sources).toHaveLength(1);
    expect(codeOf(await hh.service.recordRelatedIssues(s.id, [{ number: 9 }], "agent"))).toBe(
      "invalid-shaping",
    );
  });

  test("findings with evidence", async () => {
    const hh = await setup();
    const s = await open(hh);
    must(
      await hh.service.recordFindings(
        s.id,
        [
          finding("a"),
          {
            claim: "b",
            status: "unclear",
            evidence: [{ kind: "command", command: "ls", output: "x" }],
          },
        ],
        "agent",
      ),
    );
    const found = must(await hh.service.get(s.id)).findings;
    expect(found.map((f) => [f.claim, f.status, f.round])).toEqual([
      ["a", "confirmed", 1],
      ["b", "unclear", 1],
    ]);
    expect(
      codeOf(
        await hh.service.recordFindings(
          s.id,
          [finding(), { claim: "x", status: "confirmed", evidence: [] }],
          "agent",
        ),
      ),
    ).toBe("invalid-shaping");
    expect(must(await hh.service.get(s.id)).findings).toHaveLength(2);
  });

  test("a queued Shaping refuses findings and a closed one refuses sources", async () => {
    const hh = await setup(1);
    await open(hh);
    const q = await open(hh);
    expect(codeOf(await hh.service.recordFindings(q.id, [finding()], "agent"))).toBe(
      "shaping-queued",
    );
    must(await hh.service.decline(q.id, "x", "user"));
    expect(codeOf(await hh.service.addSources(q.id, [issue(1)], "agent"))).toBe("shaping-closed");
  });

  test("unknown Shaping", async () => {
    const hh = await setup();
    const r = await hh.service.recordFindings(idOf("shaping", "nope"), [finding()], "agent");
    expect(codeOf(r)).toBe("shaping-not-found");
  });
});

describe("review", () => {
  test("brief opens the review", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    expect(await hh.reviews.opened(hh.store.db)).toMatchObject([
      {
        idempotency_key: `shaping:${s.id}:review:1`,
        state: "open",
        version: 1,
        content: { ask: expect.stringContaining("Rate limits") },
      },
    ]);
    expect(must(await hh.service.get(s.id)).status).toBe("waiting-for-you");
  });

  test("the review carries the reference version and the findings of the Shaping", async () => {
    const hh = await setup();
    const s = await open(hh);
    must(await hh.service.recordFindings(s.id, [finding("the cap is missing")], "agent"));
    must(await hh.service.submitBrief(s.id, brief(), "agent"));
    const [review] = await hh.reviews.opened(hh.store.db);
    expect(review?.version).toBe(2);
    expect(review?.content.briefing).toContain("Finding (confirmed): the cap is missing");
  });

  test("the review names existing changes, or shows the id of an unknown one", async () => {
    const hh = await setup();
    await hh.changes.seed(hh.store.db, {
      projectId: P1,
      id: idOf("change", "c-1"),
      name: "add-login",
      stage: "not-started",
    });
    await inReview(
      hh,
      brief({
        changes: [proposed("rate-limit", { dependsOn: [{ change: "c-1" }, { change: "ghost" }] })],
        amendments: [{ changeId: "c-1", note: "also cover #10", covers: [] }],
      }),
    );
    const [review] = await hh.reviews.opened(hh.store.db);
    expect(review?.content.briefing).toEqual([
      "Decision: keep the default at 100",
      expect.stringContaining("Depends on: add-login, ghost"),
      "Amend add-login: also cover #10",
    ]);
  });

  test("unavailable review stores nothing", async () => {
    const hh = await setup();
    const s = await open(hh);
    hh.reviews.fail(true);
    expect(codeOf(await hh.service.submitBrief(s.id, brief(), "agent"))).toBe("review-unavailable");
    expect(must(await hh.service.get(s.id)).brief).toBeUndefined();
    expect(await hh.reviews.opened(hh.store.db)).toEqual([]);
    expect(await kinds(hh, s.id)).not.toContain("brief-submitted");
  });

  test("an invalid brief lists issues", async () => {
    const hh = await setup();
    const s = await open(hh);
    expect(
      codeOf(await hh.service.submitBrief(s.id, { decisions: [], changes: [] }, "agent")),
    ).toBe("invalid-brief");
  });

  test("request changes starts a new round", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    must(await requestReviewChanges(hh.deps, s.id, "split the cap into its own change"));
    must(await hh.service.submitBrief(s.id, brief(), "agent"));
    const steps = await hh.service.timeline(s.id);
    expect(
      steps
        .filter((x) => x.kind !== "opened" && x.kind !== "activated")
        .map((x) => [x.kind, x.round]),
    ).toEqual([
      ["brief-submitted", 1],
      ["changes-requested", 1],
      ["brief-submitted", 2],
    ]);
    expect((await hh.reviews.opened(hh.store.db)).map((r) => r.idempotency_key)).toEqual([
      `shaping:${s.id}:review:1`,
      `shaping:${s.id}:review:2`,
    ]);
  });

  test("findings are refused during review", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    expect(codeOf(await hh.service.recordFindings(s.id, [finding()], "agent"))).toBe(
      "brief-in-review",
    );
    must(await hh.service.addSources(s.id, [issue(30)], "agent"));
  });

  test("blank change-request note", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    const r = await requestReviewChanges(hh.deps, s.id, "");
    expect(codeOf(r)).toBe("invalid-shaping");
    expect(r.ok === false && r.error.details).toMatchObject({ issues: [{ path: "note" }] });
    expect(must(await hh.service.get(s.id)).state).toMatchObject({ review: expect.anything() });
  });

  test("an agent cannot approve", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    const before = await stateOf(hh);
    expect(codeOf(await hh.service.decline(s.id, "not needed", "agent"))).toBe("actor-not-allowed");
    expect(await stateOf(hh)).toEqual(before);
  });
});

describe("decline", () => {
  test("decline ends the Shaping", async () => {
    const hh = await setup();
    const s = await open(hh);
    must(await hh.service.decline(s.id, "duplicate of #3", "user"));
    const detail = must(await hh.service.get(s.id));
    expect(detail.status).toBe("declined");
    const last = (await hh.service.timeline(s.id)).at(-1);
    expect([last?.kind, last?.detail]).toEqual(["declined", "duplicate of #3"]);
    expect(hh.eventTypes()).toContain("shaping.declined");
  });

  test("blank decline reason", async () => {
    const hh = await setup();
    const s = await open(hh);
    const v = await hh.service.shapingsVersion(P1);
    const r = await hh.service.decline(s.id, "  ", "user");
    expect(codeOf(r)).toBe("invalid-shaping");
    expect(r.ok === false && r.error.details).toMatchObject({ issues: [{ path: "reason" }] });
    expect(await hh.service.shapingsVersion(P1)).toBe(v);
    expect(must(await hh.service.get(s.id)).state.stage).toBe("active");
  });

  test("decline during review", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    must(await hh.service.decline(s.id, "not needed", "user"));
    expect(must(await hh.service.get(s.id)).status).toBe("declined");
    expect(await hh.changes.changes(hh.store.db)).toEqual([]);
    expect(await hh.reviews.opened(hh.store.db)).toMatchObject([
      { state: "withdrawn", reason: "not needed" },
    ]);
  });

  test("Failed withdrawal keeps the Shaping in review", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    const before = await stateOf(hh);
    hh.reviews.throwOnWithdraw("down");
    await expect(hh.service.decline(s.id, "not needed", "user")).rejects.toThrow("down");
    expect(await stateOf(hh)).toEqual(before);
    expect(before.reviews).toMatchObject([{ state: "open" }]);
    expect(must(await hh.service.get(s.id)).state).toMatchObject({ review: expect.anything() });
  });

  test("a refused decline leaves the review request open", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    expect(codeOf(await hh.service.decline(s.id, "not needed", "agent"))).toBe("actor-not-allowed");
    expect(codeOf(await hh.service.decline(s.id, " ", "user"))).toBe("invalid-shaping");
    expect(await hh.reviews.opened(hh.store.db)).toMatchObject([{ state: "open", reason: null }]);
  });

  test("declining a Shaping that is not in review withdraws nothing", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    must(await requestReviewChanges(hh.deps, s.id, "split"));
    must(await hh.service.decline(s.id, "not needed", "user"));
    expect(hh.reviews.withdrawCalls).toBe(0);
  });

  test("late review answer after decline", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    must(await hh.service.decline(s.id, "not needed", "user"));
    expect(codeOf(await approveReview(hh.deps, s.id))).toBe("shaping-closed");
    expect(codeOf(await requestReviewChanges(hh.deps, s.id, "x"))).toBe("shaping-closed");
    expect(await hh.changes.changes(hh.store.db)).toEqual([]);
  });
});

describe("progress", () => {
  const lastStep = async (hh: Harness, id: Parameters<Harness["service"]["timeline"]>[0]) =>
    present((await hh.service.timeline(id)).at(-1), "step");

  test("progress during review", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    const v = await hh.service.shapingsVersion(P1);
    const mark = hh.bus.published.length;
    must(await hh.service.recordProgress(s.id, "surveyed the rate limiter", "agent"));
    expect(await lastStep(hh, s.id)).toMatchObject({
      kind: "progress",
      actor: "agent",
      detail: "surveyed the rate limiter",
    });
    expect(await hh.service.shapingsVersion(P1)).toBe(v + 1);
    expect(hh.bus.published.slice(mark)).toEqual([
      expect.objectContaining({
        type: "shaping.step-recorded",
        payload: { shapingId: s.id, step: "progress" },
      }),
    ]);
  });

  test("progress on a queued or closed Shaping", async () => {
    const hh = await setup(1);
    const a = await open(hh);
    const queued = await open(hh);
    expect(codeOf(await hh.service.recordProgress(queued.id, "x", "agent"))).toBe("shaping-queued");
    must(await hh.service.decline(a.id, "dup", "user"));
    expect(codeOf(await hh.service.recordProgress(a.id, "x", "agent"))).toBe("shaping-closed");
  });

  test("progress on an unknown Shaping", async () => {
    const hh = await setup();
    const ghost = idOf("shaping", "ghost");
    expect(codeOf(await hh.service.recordProgress(ghost, "x", "agent"))).toBe("shaping-not-found");
  });

  test("multi-line progress", async () => {
    const hh = await setup();
    const s = await open(hh);
    const v = await hh.service.shapingsVersion(P1);
    expect(codeOf(await hh.service.recordProgress(s.id, "a\nb", "agent"))).toBe("invalid-shaping");
    expect(await hh.service.shapingsVersion(P1)).toBe(v);
    expect(await kinds(hh, s.id)).not.toContain("progress");
  });
});

describe("version, rows and rollback", () => {
  test("refusals keep the version", async () => {
    const hh = await setup();
    const s = await open(hh);
    must(await hh.service.recordFindings(s.id, [finding()], "agent"));
    expect(await hh.service.decline(s.id, "not needed", "agent")).toMatchObject({ ok: false });
    expect(await hh.service.shapingsVersion(P1)).toBe(2);
  });

  test("refusal table: version and bus unchanged", async () => {
    const hh = await setup(8);
    const a = await open(hh);
    const closed = must(await hh.service.decline((await open(hh)).id, "x", "user"));
    const ghost = idOf("shaping", "ghost");
    await hh.changes.seed(hh.store.db, {
      projectId: P1,
      id: idOf("change", "c-started"),
      name: "started",
      stage: "started",
    });
    const rev = await open(hh, { title: "reviewing" });
    must(await hh.service.submitBrief(rev.id, brief(), "agent"));
    const amend = await inReview(
      hh,
      brief({ amendments: [{ changeId: "c-started", note: "n", covers: [] }] }),
      { title: "amend" },
    );
    const refused = await inReview(hh, undefined, { title: "refused" });
    hh.changes.refuseOn(0, "invalid-change");
    const draft = await open(hh, { title: "draft" });
    const v = await hh.service.shapingsVersion(P1);
    const published = hh.bus.published.length;
    type Run = [string, () => Promise<Res<unknown>>];
    const refusals: Run[] = [
      ["shaping-not-found", () => hh.service.recordFindings(ghost, [finding()], "agent")],
      ["shaping-closed", () => hh.service.addSources(closed.id, [issue(3)], "agent")],
      ["invalid-shaping", () => hh.service.recordFindings(a.id, [], "agent")],
      ["actor-not-allowed", () => hh.service.decline(a.id, "x", "agent")],
      ["not-in-review", () => approveReview(hh.deps, a.id)],
      ["not-in-review", () => requestReviewChanges(hh.deps, a.id, "n")],
      ["invalid-brief", () => hh.service.submitBrief(a.id, {}, "agent")],
      ["brief-in-review", () => hh.service.recordFindings(rev.id, [finding()], "agent")],
      ["amend-not-allowed", () => approveReview(hh.deps, amend.id)],
      ["change-refused", () => approveReview(hh.deps, refused.id)],
      [
        "review-unavailable",
        async () => {
          hh.reviews.fail(true);
          return hh.service.submitBrief(draft.id, brief(), "agent");
        },
      ],
    ];
    for (const [code, run] of refusals) expect(codeOf(await run())).toBe(code);
    expect(await hh.service.shapingsVersion(P1)).toBe(v);
    expect(hh.bus.published).toHaveLength(published);
  });

  test("a refusal after in-unit writes rolls everything back", async () => {
    const hh = await setup();
    const s = await open(hh);
    const mark = hh.bus.published.length;
    hh.reviews.failAfterWrite(true);
    expect(codeOf(await hh.service.submitBrief(s.id, brief(), "agent"))).toBe("review-unavailable");
    expect(await hh.reviews.opened(hh.store.db)).toEqual([]);
    expect(hh.eventTypes(mark)).toEqual([]);
  });

  test("logs carry codes and ids, never brief, finding or source text", async () => {
    const hh = await setup();
    hh.pins.set(P1, "pack-not-installed");
    await hh.service.open(newShaping({ title: "SECRET-TITLE" }), "agent");
    hh.pins.set(P1, PIN);
    const s = await inReview(hh, brief({ decisions: ["SECRET-DECISION"] }), {
      title: "t",
      sources: [issue(12, "SECRET-VERSION")],
    });
    hh.changes.refuseOn(0, "invalid-change");
    await approveReview(hh.deps, s.id);
    const logs =
      hh.deps.logger instanceof Object && "logs" in hh.deps.logger ? hh.deps.logger.logs : [];
    expect(logs).toContainEqual(
      expect.objectContaining({ fields: { projectId: P1, code: "pack-not-installed" } }),
    );
    expect(logs).toContainEqual(
      expect.objectContaining({
        fields: { shapingId: s.id, step: "create:0", code: "invalid-change" },
      }),
    );
    expect(JSON.stringify(logs)).not.toContain("SECRET");
  });

  test("the open span carries the Shaping id", async () => {
    const hh = await setup();
    const s = await open(hh);
    const span = present(
      hh.tracer.spans.findLast((x) => x.name === "shapings.open"),
      "span",
    );
    expect(span.attributes["shaping.id"]).toBe(s.id);
  });

  test("rows in order", async () => {
    const hh = await setup();
    const s = await open(hh);
    must(await hh.service.recordFindings(s.id, [finding()], "agent"));
    must(await hh.service.recordProgress(s.id, "surveyed", "agent"));
    must(await hh.service.submitBrief(s.id, brief(), "agent"));
    must(await requestReviewChanges(hh.deps, s.id, "n"));
    must(await hh.service.submitBrief(s.id, brief(), "agent"));
    must(await approveReview(hh.deps, s.id));
    expect(await kinds(hh, s.id)).toEqual([
      "opened",
      "activated",
      "findings-recorded",
      "progress",
      "brief-submitted",
      "changes-requested",
      "brief-submitted",
      "approved",
    ]);
  });
  test("restart keeps the Shaping", async () => {
    const hh = await setup();
    const source: ShapingSource = {
      kind: "issue",
      number: 12,
      version: "v1",
      title: "Issue 12",
      content: "Limit requests per IP",
      tags: ["backend", "data"],
    };
    const s = await open(hh, { key: "k", sources: [source] });
    must(await hh.service.recordFindings(s.id, [finding()], "agent"));
    must(await hh.service.recordProgress(s.id, "surveyed", "agent"));
    must(await hh.service.submitBrief(s.id, brief(), "agent"));
    const snapshot = async (service: Harness["service"]) => ({
      detail: must(await service.get(s.id)),
      timeline: await service.timeline(s.id),
      version: await service.shapingsVersion(P1),
    });
    const before = await snapshot(hh.service);
    const reopened = openStore<FakeDb>(hh.store.path);
    try {
      await migrateToLatest(reopened, [
        storeMigrations,
        shapingsMigrations,
        shapingFakesMigrations,
      ]);
      const service = createShapingsService({ ...hh.deps, db: reopened });
      const after = await snapshot(service);
      expect(after).toEqual(before);
      expect(after.detail.sources).toEqual([source]);
    } finally {
      await reopened.destroy();
    }
  });

  test("rollback publishes nothing", async () => {
    const hh = await setup();
    const failing = await setupFailing(hh);
    await expect(failing.open(newShaping(), "agent")).rejects.toThrow("injected");
    expect(await hh.service.listShapings(P1)).toEqual([]);
    expect(hh.bus.published).toEqual([]);
  });
});

const failingDeps = (hh: Harness): Harness["deps"] => ({
  ...hh.deps,
  db: hh.store.db.withPlugin(failOn("shaping_board")),
});
const setupFailing = async (hh: Harness) => createShapingsService(failingDeps(hh));

type Sid = ReturnType<typeof idOf<"shaping">>;

describe("every command writes in one transaction", () => {
  type Run = (service: Harness["service"], id: Sid, deps: Harness["deps"]) => Promise<unknown>;
  const cases: [string, (hh: Harness) => Promise<Sid>, Run][] = [
    [
      "open",
      async (hh) => (await open(hh)).id,
      (s) => s.open(newShaping({ title: "New" }), "agent"),
    ],
    [
      "addSources",
      async (hh) => (await open(hh)).id,
      (s, id) => s.addSources(id, [issue(77)], "agent"),
    ],
    [
      "recordRelatedIssues",
      async (hh) => (await open(hh)).id,
      (s, id) =>
        s.recordRelatedIssues(id, [{ number: 9, title: "t", state: "open", reason: "r" }], "agent"),
    ],
    [
      "recordFindings",
      async (hh) => (await open(hh)).id,
      (s, id) => s.recordFindings(id, [finding()], "agent"),
    ],
    [
      "recordProgress",
      async (hh) => (await open(hh)).id,
      (s, id) => s.recordProgress(id, "surveyed", "agent"),
    ],
    [
      "submitBrief",
      async (hh) => (await open(hh)).id,
      (s, id) => s.submitBrief(id, brief(), "agent"),
    ],
    [
      "requestChanges",
      async (hh) => (await inReview(hh)).id,
      (_s, id, deps) => requestReviewChanges(deps, id, "n"),
    ],
    [
      "approve",
      async (hh) => {
        const b = brief({ changes: [proposed("a", { covers: [12] }), proposed("b")] });
        return (await inReview(hh, b)).id;
      },
      (_s, id, deps) => approveReview(deps, id),
    ],
    [
      "decline",
      async (hh) => {
        const a = await open(hh);
        await open(hh);
        return a.id;
      },
      (s, id) => s.decline(id, "dup", "user"),
    ],
    [
      "activateQueued",
      async (hh) => {
        hh.limit.set(1);
        await open(hh);
        const q = await open(hh);
        hh.limit.set(2);
        return q.id;
      },
      (s) => s.activateQueued(),
    ],
  ];
  for (const [name, fixture, run] of cases) {
    test(name, async () => {
      const hh = await setup(name === "decline" ? 1 : 5);
      const id = await fixture(hh);
      const before = await stateOf(hh);
      await expect(run(await setupFailing(hh), id, failingDeps(hh))).rejects.toThrow("injected");
      expect(await stateOf(hh)).toEqual(before);
    });
  }
});

describe("tracing", () => {
  test("progress command is traced", async () => {
    const hh = await setup(1);
    await open(hh);
    const queued = await open(hh);
    await hh.service.recordProgress(queued.id, "x", "agent");
    const span = present(
      hh.tracer.spans.findLast((x) => x.name === "shapings.recordProgress"),
      "span",
    );
    expect(span.attributes).toMatchObject({
      "shaping.id": queued.id,
      "error.code": "shaping-queued",
    });
  });

  test("refused command is traced", async () => {
    const hh = await setup();
    const id = idOf("change", "c-1");
    await hh.changes.seed(hh.store.db, { projectId: P1, id, name: "started", stage: "started" });
    const s = await inReview(
      hh,
      brief({ amendments: [{ changeId: "c-1", note: "n", covers: [] }] }),
    );
    await approveReview(hh.deps, s.id);
    await hh.service.decline(s.id, "not needed", "agent");
    const attributesOf = (name: string) =>
      present(
        hh.tracer.spans.findLast((x) => x.name === name),
        "span",
      ).attributes;
    expect(attributesOf("shapings.approve")).toMatchObject({
      "shaping.id": s.id,
      "error.code": "amend-not-allowed",
    });
    expect(attributesOf("shapings.decline")).toMatchObject({
      "shaping.id": s.id,
      "error.code": "actor-not-allowed",
    });
  });
});

describe("queue order", () => {
  test("Queued Shapings opened in the same instant activate in open order", async () => {
    for (let round = 0; round < 20; round++) {
      const hh = await setupShapings({ limit: 1, ids: systemIdGenerator });
      h = hh;
      try {
        const a = await open(hh);
        const b = await open(hh, { title: "Second" });
        await open(hh, { title: "Third" });
        must(await hh.service.decline(a.id, "dup", "user"));
        expect(must(await hh.service.get(b.id)).state.stage).toBe("active");
      } finally {
        await hh.dispose();
        h = undefined;
      }
    }
  });
});
