import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ShapingId } from "@livespec/contracts";
import { transact } from "@livespec/store";
import type { FakeUnit } from "../fakes/index.ts";
import { approveInUnit, shapingVersionInUnit } from "../../src/review/index.ts";
import {
  approveReview,
  brief,
  codeOf,
  inReview,
  must,
  open,
  present,
  proposed,
  requestReviewChanges,
  setupShapings,
  stateOf,
  type Harness,
} from "../server/test-support.ts";
import { failOn } from "../testing/fail-on.ts";

let h: Harness | undefined;
afterEach(async () => {
  await h?.dispose();
  h = undefined;
});

const setup = async (limit = 5) => (h = await setupShapings({ limit }));
const other = idOf("request", "r-1");
const ghost = idOf("shaping", "ghost");
const finding = {
  claim: "the cap is missing",
  status: "confirmed",
  evidence: [{ kind: "file", path: "a.ts", line: 1 }],
};

describe("which review a decision answers", () => {
  test("Another request does not decide the Shaping", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    const before = await stateOf(hh);
    expect(codeOf(await approveReview(hh.deps, s.id, other))).toBe("not-in-review");
    expect(codeOf(await requestReviewChanges(hh.deps, s.id, "split", other))).toBe("not-in-review");
    expect(await stateOf(hh)).toEqual(before);
  });

  test("Late review answer after decline", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    must(await hh.service.decline(s.id, "not needed", "user"));
    expect(codeOf(await approveReview(hh.deps, s.id, other))).toBe("shaping-closed");
    expect(codeOf(await requestReviewChanges(hh.deps, s.id, "x", other))).toBe("shaping-closed");
    expect(await hh.changes.changes(hh.store.db)).toEqual([]);
  });

  test("a Shaping without a review, or an unknown one, is refused", async () => {
    const hh = await setup();
    const s = await open(hh);
    expect(codeOf(await approveReview(hh.deps, s.id))).toBe("not-in-review");
    expect(codeOf(await approveReview(hh.deps, ghost))).toBe("shaping-not-found");
    expect(codeOf(await requestReviewChanges(hh.deps, ghost, "x"))).toBe("shaping-not-found");
  });

  test("the note is checked after the request", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    expect(codeOf(await requestReviewChanges(hh.deps, s.id, "", other))).toBe("not-in-review");
    const refused = await requestReviewChanges(hh.deps, s.id, "");
    expect(codeOf(refused)).toBe("invalid-shaping");
    expect(!refused.ok && refused.error.details).toMatchObject({ issues: [{ path: "note" }] });
  });
});

describe("deciding in the caller's unit", () => {
  test("requesting changes ends the review and starts the next round", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    const next = must(await requestReviewChanges(hh.deps, s.id, "split the cap"));
    expect(next).toMatchObject({ round: 2, state: { stage: "active" } });
    expect(next.state).not.toHaveProperty("review");
    expect((await hh.service.timeline(s.id)).at(-1)).toMatchObject({
      kind: "changes-requested",
      actor: "user",
      detail: "split the cap",
    });
  });

  test("A refused creation leaves nothing", async () => {
    const hh = await setup();
    const s = await inReview(
      hh,
      brief({ changes: [proposed("a", { covers: [12] }), proposed("b"), proposed("c")] }),
    );
    const before = await stateOf(hh);
    hh.changes.refuseOn(1, "invalid-change");
    const refused = await approveReview(hh.deps, s.id);
    expect(codeOf(refused)).toBe("change-refused");
    expect(!refused.ok && refused.error.details).toEqual({
      step: "create:1",
      code: "invalid-change",
    });
    expect(await stateOf(hh)).toEqual(before);
    expect(before).toMatchObject({ changes: [], effects: [], reviews: [{ state: "open" }] });
  });

  test("Events are recorded in order", async () => {
    const hh = await setup(1);
    const s = await inReview(hh);
    const queued = await open(hh, { title: "Queued" });
    const mark = hh.bus.published.length;
    must(await approveReview(hh.deps, s.id));
    expect(hh.eventTypes(mark)).toEqual([
      "change.created",
      "shaping.approved",
      "shaping.activated",
    ]);
    expect(must(await hh.service.get(queued.id)).state.stage).toBe("active");
  });

  test("events stay on the unit and the given limit is used", async () => {
    const hh = await setup(1);
    const s = await inReview(hh);
    await open(hh, { title: "Second" });
    await open(hh, { title: "Third" });
    const mark = hh.bus.published.length;
    if (s.state.stage !== "active") throw new Error("expected active");
    const requestId = present(s.state.review, "review").requestId;
    const { events } = await transact(hh.store.db, hh.clock, async (unit: FakeUnit) => {
      const proposal = [
        { base: "rate-limit", priority: "normal", dependsOn: [], name: "rate-limit" },
      ];
      const req = { shapingId: s.id, requestId, limit: 2, notes: "", comments: [], proposal };
      must(await approveInUnit(hh.deps, unit, req));
    });
    expect(events.filter((e) => e.type === "shaping.activated")).toHaveLength(2);
    expect(hh.eventTypes(mark)).toEqual([]);
  });
});

test("shapingVersionInUnit reads the reference version through the unit", async () => {
  const hh = await setup();
  const versionOf = async (id: ShapingId) =>
    (
      await transact(hh.store.db, hh.clock, (unit: FakeUnit) =>
        shapingVersionInUnit(hh.deps, unit, id),
      )
    ).value;
  const s = await open(hh);
  expect(await versionOf(s.id)).toBe(1);
  must(await hh.service.recordFindings(s.id, [finding], "agent"));
  expect(await versionOf(s.id)).toBe(2);
  expect(await versionOf(ghost)).toBeUndefined();
});

describe("Every command writes in one transaction", () => {
  const cases: [string, (deps: Harness["deps"], id: ShapingId) => Promise<unknown>][] = [
    ["approve", (deps, id) => approveReview(deps, id)],
    ["requestChanges", (deps, id) => requestReviewChanges(deps, id, "split")],
  ];
  for (const [name, decide] of cases) {
    test(name, async () => {
      const hh = await setup();
      const s = await inReview(hh);
      const before = await stateOf(hh);
      const db = hh.store.db.withPlugin(failOn("shaping_board"));
      await expect(decide({ ...hh.deps, db }, s.id)).rejects.toThrow("injected");
      expect(await stateOf(hh)).toEqual(before);
    });
  }
});

describe("tracing", () => {
  test("both decisions run in a span with the Shaping id and the refusal's code", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    await approveReview(hh.deps, s.id, other);
    await requestReviewChanges(hh.deps, s.id, " ");
    const spans = hh.tracer.spans.slice(-2);
    expect(spans).toEqual([
      {
        name: "shapings.approve",
        attributes: {
          "shaping.id": s.id,
          "project.id": s.projectId,
          "error.code": "not-in-review",
        },
      },
      {
        name: "shapings.requestChanges",
        attributes: {
          "shaping.id": s.id,
          "project.id": s.projectId,
          "error.code": "invalid-shaping",
        },
      },
    ]);
  });
});
