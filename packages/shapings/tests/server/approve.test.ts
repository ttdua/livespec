import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  P1,
  approveReview,
  requestReviewChanges,
  brief,
  codeOf,
  inReview,
  issue,
  must,
  open,
  present,
  proposed,
  setupShapings,
  stateOf,
  type Harness,
} from "./test-support.ts";

let h: Harness | undefined;
afterEach(async () => {
  await h?.dispose();
  h = undefined;
});

const setup = async (limit = 5) => (h = await setupShapings({ limit }));
const changeId = (raw: string) => idOf("change", raw);
const finding = {
  claim: "the cap is missing",
  status: "confirmed",
  evidence: [{ kind: "file", path: "a.ts", line: 1 }],
};

describe("approval", () => {
  test("approval creates every proposed change with its dependencies", async () => {
    const hh = await setup();
    const b = brief({
      changes: [
        proposed("per-ip-cap", { dependsOn: [{ proposed: 1 }] }),
        proposed("rate-limit", { covers: [12] }),
      ],
    });
    const s = await inReview(hh, b);
    const approved = must(await approveReview(hh.deps, s.id));
    const changes = await hh.changes.changes(hh.store.db);
    expect(changes.map((c) => c.name)).toEqual(["rate-limit", "per-ip-cap"]);
    expect(changes[1]?.dependsOn).toEqual(changes[0] === undefined ? [] : [changes[0].id]);
    expect(changes.every((c) => c.shapingId === s.id)).toBe(true);
    expect(approved.state.stage).toBe("approved");
    const event = present(
      hh.bus.published.find((e) => e.type === "shaping.approved"),
      "approved event",
    );
    const named = "changeIds" in event.payload ? event.payload.changeIds : [];
    expect([...named].toSorted()).toEqual(changes.map((c) => c.id).toSorted());
    expect(
      hh.eventTypes().filter((t) => t !== "shaping.opened" && t !== "shaping.activated"),
    ).toEqual(["shaping.step-recorded", "change.created", "change.created", "shaping.approved"]);
  });

  test("final names come from the changes service", async () => {
    const hh = await setup();
    await hh.changes.seed(hh.store.db, {
      projectId: P1,
      id: changeId("c-old"),
      name: "rate-limit",
      stage: "closed",
    });
    const s = await inReview(hh);
    const approved = must(await approveReview(hh.deps, s.id));
    expect(approved.state).toMatchObject({
      outcome: { created: [{ name: "rate-limit-2", index: 0 }] },
    });
  });

  test("amending a started change is refused", async () => {
    const hh = await setup();
    await hh.changes.seed(hh.store.db, {
      projectId: P1,
      id: changeId("c-1"),
      name: "add-login",
      stage: "started",
    });
    const b = brief({ amendments: [{ changeId: "c-1", note: "n", covers: [] }] });
    const s = await inReview(hh, b);
    const r = await approveReview(hh.deps, s.id);
    expect(codeOf(r)).toBe("amend-not-allowed");
    expect(r.ok === false && r.error.details).toMatchObject({ changeId: "c-1" });
    expect(await hh.changes.changes(hh.store.db)).toEqual([]);
    expect(must(await hh.service.get(s.id)).status).toBe("waiting-for-you");
  });

  test("unknown existing dependency is refused", async () => {
    const hh = await setup();
    const b = brief({
      changes: [proposed("rate-limit", { dependsOn: [{ change: "ghost" }] })],
    });
    const s = await inReview(hh, b);
    const r = await approveReview(hh.deps, s.id);
    expect(codeOf(r)).toBe("invalid-brief");
    expect(r.ok === false && r.error.details).toMatchObject({
      issues: [{ path: "changes.0.dependsOn.0" }],
    });
    expect(await hh.changes.changes(hh.store.db)).toEqual([]);
  });

  test("amendment of a not-started change", async () => {
    const hh = await setup();
    await hh.changes.seed(hh.store.db, {
      projectId: P1,
      id: changeId("c-1"),
      name: "add-login",
      stage: "not-started",
    });
    const b = brief({
      changes: [],
      amendments: [{ changeId: "c-1", note: "also cover #12", covers: [12] }],
    });
    const s = await inReview(hh, b);
    const approved = must(await approveReview(hh.deps, s.id));
    expect(await hh.changes.notes(hh.store.db)).toEqual([
      { change_id: "c-1", note: "also cover #12" },
    ]);
    expect(approved.state).toMatchObject({
      outcome: { created: [], amended: [{ id: "c-1", name: "add-login" }] },
    });
    expect(await hh.changes.changes(hh.store.db)).toEqual([]);
  });

  test("context package carries the brief", async () => {
    const hh = await setup();
    const s = await open(hh, { sources: [issue(12, "v1")] });
    must(await hh.service.recordFindings(s.id, [finding], "agent"));
    must(await hh.service.submitBrief(s.id, brief(), "agent"));
    must(await approveReview(hh.deps, s.id));
    const [change] = await hh.changes.changes(hh.store.db);
    const context = present(change, "change").context;
    expect(context.summary).toContain("Intent of rate-limit");
    expect(context.summary).toContain("keep the default at 100");
    expect(context.summary).toContain("the cap is missing");
    expect(context.references).toContain("issue#12@v1");
  });

  test("approval with an activation bumps once", async () => {
    const hh = await setup(1);
    const s = await inReview(hh);
    const q = await open(hh);
    const before = await hh.service.shapingsVersion(P1);
    must(await approveReview(hh.deps, s.id));
    expect(must(await hh.service.get(q.id)).state.stage).toBe("active");
    expect(await hh.service.shapingsVersion(P1)).toBe(before + 1);
  });
});

describe("approval is all or nothing", () => {
  const three = () =>
    brief({
      changes: [proposed("a", { covers: [12] }), proposed("b"), proposed("c")],
    });

  test("a refused creation leaves nothing", async () => {
    const hh = await setup();
    const s = await inReview(hh, three());
    const mark = hh.bus.published.length;
    hh.changes.refuseOn(1, "invalid-change");
    const r = await approveReview(hh.deps, s.id);
    expect(codeOf(r)).toBe("change-refused");
    expect(r.ok === false && r.error.details).toEqual({ step: "create:1", code: "invalid-change" });
    expect(await hh.changes.changes(hh.store.db)).toEqual([]);
    expect(await hh.effects()).toEqual([]);
    expect(hh.eventTypes(mark)).toEqual([]);
    expect(must(await hh.service.get(s.id)).state).toMatchObject({ stage: "active", review: {} });
  });

  test("decline after a refused approval creates nothing", async () => {
    const hh = await setup();
    const s = await inReview(hh, three());
    hh.changes.refuseOn(1, "invalid-change");
    await approveReview(hh.deps, s.id);
    must(await hh.service.decline(s.id, "no", "user"));
    expect(await hh.changes.changes(hh.store.db)).toEqual([]);
    expect(must(await hh.service.get(s.id)).status).toBe("declined");
  });

  test("request changes after a refused approval", async () => {
    const hh = await setup();
    const s = await inReview(hh, three());
    hh.changes.refuseOn(1, "invalid-change");
    await approveReview(hh.deps, s.id);
    const next = must(await requestReviewChanges(hh.deps, s.id, "split"));
    expect(next.round).toBe(2);
    expect(await hh.changes.changes(hh.store.db)).toEqual([]);
  });

  test("a missing amended change is refused", async () => {
    const hh = await setup();
    const b = brief({ changes: [], amendments: [{ changeId: "ghost", note: "n", covers: [] }] });
    await hh.changes.seed(hh.store.db, {
      projectId: P1,
      id: changeId("ghost"),
      name: "x",
      stage: "not-started",
    });
    const s = await inReview(hh, b);
    await hh.store.db.deleteFrom("shapingfake_change").execute();
    const r = await approveReview(hh.deps, s.id);
    expect(codeOf(r)).toBe("amend-not-allowed");
  });
});

describe("approval amend refusals", () => {
  test("a refused amendment returns change-refused and leaves nothing", async () => {
    const hh = await setup();
    await hh.changes.seed(hh.store.db, {
      projectId: P1,
      id: changeId("c-1"),
      name: "add-login",
      stage: "not-started",
    });
    const b = brief({
      changes: [proposed("rate-limit", { covers: [12] })],
      amendments: [{ changeId: "c-1", note: "n", covers: [] }],
    });
    const s = await inReview(hh, b);
    const mark = hh.bus.published.length;
    hh.changes.refuseNoteOn(changeId("c-1"), "note-refused");
    const r = await approveReview(hh.deps, s.id);
    expect(codeOf(r)).toBe("change-refused");
    expect(r.ok === false && r.error.details).toEqual({ step: "amend:c-1", code: "note-refused" });
    expect(await hh.changes.changes(hh.store.db)).toEqual([]);
    expect(await hh.changes.notes(hh.store.db)).toEqual([]);
    expect(await hh.effects()).toEqual([]);
    expect(hh.eventTypes(mark)).toEqual([]);
    expect(must(await hh.service.get(s.id)).state).toMatchObject({ stage: "active", review: {} });
  });
});

describe("forge effects planned at approval", () => {
  test("a whole Shaping before approval leaves the forge untouched", async () => {
    const hh = await setup();
    const s = await open(hh);
    must(await hh.service.recordFindings(s.id, [finding], "agent"));
    must(
      await hh.service.recordRelatedIssues(
        s.id,
        [{ number: 9, title: "t", state: "open", reason: "r" }],
        "agent",
      ),
    );
    must(await hh.service.submitBrief(s.id, brief(), "agent"));
    must(await requestReviewChanges(hh.deps, s.id, "n"));
    expect(await hh.effects()).toEqual([]);
  });

  test("declined Shaping writes nothing", async () => {
    const hh = await setup();
    const s = await open(hh);
    must(await hh.service.decline(s.id, "dup", "user"));
    expect(await hh.effects()).toEqual([]);
  });

  test("covered related issue and amendment", async () => {
    const hh = await setup();
    await hh.changes.seed(hh.store.db, {
      projectId: P1,
      id: changeId("c-1"),
      name: "add-login",
      stage: "not-started",
    });
    const s = await open(hh, { sources: [{ kind: "message", messageId: "m-1", version: "1" }] });
    must(
      await hh.service.recordRelatedIssues(
        s.id,
        [
          { number: 9, title: "t", state: "open", reason: "r" },
          { number: 10, title: "t", state: "open", reason: "r" },
        ],
        "agent",
      ),
    );
    must(
      await hh.service.submitBrief(
        s.id,
        brief({
          changes: [proposed("rate-limit", { covers: [9] })],
          amendments: [{ changeId: "c-1", note: "n", covers: [10] }],
        }),
        "agent",
      ),
    );
    must(await approveReview(hh.deps, s.id));
    const effects = await hh.effects();
    expect(effects.map((e) => e.idempotency_key).toSorted()).toEqual([
      `shaping:${s.id}:comment:10`,
      `shaping:${s.id}:comment:9`,
      `shaping:${s.id}:label:10:livespec:add-login`,
      `shaping:${s.id}:label:9:livespec:rate-limit`,
    ]);
    expect(effects.some((e) => e.kind === "shaping.change-issue")).toBe(false);
  });

  test("message-only Shaping with no change", async () => {
    const hh = await setup();
    const s = await open(hh, { sources: [{ kind: "message", messageId: "m-1", version: "1" }] });
    must(
      await hh.service.submitBrief(
        s.id,
        { decisions: [], changes: [], noChangeReason: "already fixed" },
        "agent",
      ),
    );
    must(await approveReview(hh.deps, s.id));
    expect(await hh.effects()).toEqual([]);
  });

  test("no-change outcome comments the reason", async () => {
    const hh = await setup();
    const s = await open(hh);
    must(
      await hh.service.submitBrief(
        s.id,
        { decisions: [], changes: [], noChangeReason: "already fixed by add-login" },
        "agent",
      ),
    );
    must(await approveReview(hh.deps, s.id));
    const effects = await hh.effects();
    expect(effects.map((e) => e.kind)).toEqual(["shaping.issue-comment"]);
    expect(effects[0]?.payload).toContain("already fixed by add-login");
  });
});

describe("refusal messages hold no internal id", () => {
  const seed = (hh: Harness, stage: "started" | "not-started") =>
    hh.changes.seed(hh.store.db, {
      projectId: P1,
      id: changeId("c-1"),
      name: "add-login",
      stage,
    });
  const amending = brief({ changes: [], amendments: [{ changeId: "c-1", note: "n", covers: [] }] });
  const messageOf = (r: Awaited<ReturnType<typeof approveReview>>) => (r.ok ? "" : r.error.message);

  test("a change that cannot be amended is named", async () => {
    const hh = await setup();
    await seed(hh, "started");
    const s = await inReview(hh, amending);
    expect(messageOf(await approveReview(hh.deps, s.id))).toBe(
      "change add-login cannot be amended",
    );
  });

  test("a missing amended change is not named by its id", async () => {
    const hh = await setup();
    await seed(hh, "not-started");
    const s = await inReview(hh, amending);
    await hh.store.db.deleteFrom("shapingfake_change").execute();
    expect(messageOf(await approveReview(hh.deps, s.id))).toBe("the change cannot be amended");
  });

  test("a refused amendment names its change", async () => {
    const hh = await setup();
    await seed(hh, "not-started");
    const s = await inReview(hh, amending);
    hh.changes.refuseNoteOn(changeId("c-1"), "note-refused");
    expect(messageOf(await approveReview(hh.deps, s.id))).toBe(
      "the changes service refused to amend add-login: note-refused",
    );
  });

  test("a refused creation names the proposed change", async () => {
    const hh = await setup();
    const s = await inReview(hh, brief({ changes: [proposed("rate-limit", { covers: [12] })] }));
    hh.changes.refuseOn(0, "invalid-change");
    expect(messageOf(await approveReview(hh.deps, s.id))).toBe(
      "the changes service refused to create rate-limit: invalid-change",
    );
  });

  test("an unknown Shaping is not named by its id", async () => {
    const hh = await setup();
    const ghost = idOf("shaping", "shaping_ghost");
    const refused = await approveReview(hh.deps, ghost);
    expect(messageOf(refused)).toBe("the shaping was not found");
    expect(refused.ok ? undefined : refused.error.details).toEqual({ shapingId: ghost });
  });
});

const shown = (base: string, over: Record<string, unknown> = {}) => ({
  base,
  priority: "normal",
  dependsOn: [],
  name: base,
  ...over,
});
const two = () =>
  brief({
    changes: [
      proposed("rate-limit", { covers: [12] }),
      proposed("per-ip-cap", { dependsOn: [{ proposed: 0 }] }),
    ],
  });
const taken = (hh: Harness, name: string) =>
  hh.changes.seed(hh.store.db, {
    projectId: P1,
    id: changeId(`c-${name}`),
    name,
    stage: "not-started",
  });

describe("reviewed proposal", () => {
  test("Edited proposal is what is created", async () => {
    const hh = await setup();
    const s = await inReview(hh, two());
    const proposal = [shown("request-limit", { priority: "high" }), shown("per-ip-cap")];
    const approved = must(await approveReview(hh.deps, s.id, undefined, { proposal }));
    const [first, second] = await hh.changes.changes(hh.store.db);
    expect(first).toMatchObject({ name: "request-limit", priority: "high" });
    expect(second).toMatchObject({ name: "per-ip-cap", dependsOn: [] });
    expect(present(first, "first").context.summary).toContain("Intent of rate-limit");
    expect(present(second, "second").context.summary).toContain("Intent of per-ip-cap");
    const edited = [
      { base: "request-limit", priority: "high", intent: "Intent of rate-limit" },
      { base: "per-ip-cap", dependsOn: [] },
    ];
    expect(approved.brief?.changes).toMatchObject(edited);
    expect(must(await hh.service.get(s.id)).brief?.changes).toMatchObject(edited);
  });

  test("Name taken after it was shown", async () => {
    const hh = await setup();
    const s = await inReview(hh);
    await taken(hh, "rate-limit");
    const before = await stateOf(hh);
    const r = await approveReview(hh.deps, s.id, undefined, { proposal: [shown("rate-limit")] });
    expect(codeOf(r)).toBe("names-changed");
    expect(r.ok === false && r.error.details).toEqual({
      names: [{ shown: "rate-limit", actual: "rate-limit-2" }],
    });
    expect(await stateOf(hh)).toEqual(before);
    expect(must(await hh.service.get(s.id)).status).toBe("waiting-for-you");
  });

  test("Shown suffix is accepted", async () => {
    const hh = await setup();
    await taken(hh, "rate-limit");
    const s = await inReview(hh);
    const proposal = [shown("rate-limit", { name: "rate-limit-2" })];
    must(await approveReview(hh.deps, s.id, undefined, { proposal }));
    expect((await hh.changes.changes(hh.store.db)).map((c) => c.name)).toEqual(["rate-limit-2"]);
  });

  test("Removing a dependency on an unknown change", async () => {
    const hh = await setup();
    const b = brief({
      changes: [proposed("rate-limit", { covers: [12], dependsOn: [{ change: "ghost" }] })],
    });
    const s = await inReview(hh, b);
    must(await approveReview(hh.deps, s.id, undefined, { proposal: [shown("rate-limit")] }));
    expect(await hh.changes.changes(hh.store.db)).toMatchObject([
      { name: "rate-limit", dependsOn: [] },
    ]);
  });

  test("swapped names are created as shown", async () => {
    const hh = await setup();
    const s = await inReview(hh, two());
    const proposal = [shown("per-ip-cap"), shown("rate-limit", { dependsOn: [{ proposed: 0 }] })];
    const approved = must(await approveReview(hh.deps, s.id, undefined, { proposal }));
    expect(approved.state).toMatchObject({
      outcome: {
        created: [
          { index: 0, name: "per-ip-cap" },
          { index: 1, name: "rate-limit" },
        ],
      },
    });
  });

  test("a missing proposal is refused before the amended change is looked at", async () => {
    const hh = await setup();
    await hh.changes.seed(hh.store.db, {
      projectId: P1,
      id: changeId("c-1"),
      name: "add-login",
      stage: "started",
    });
    const b = brief({ amendments: [{ changeId: "c-1", note: "n", covers: [] }] });
    const s = await inReview(hh, b);
    const r = await approveReview(hh.deps, s.id, undefined, { proposal: undefined });
    expect(codeOf(r)).toBe("invalid-brief");
  });
});

describe("words of an approval", () => {
  test("Notes reach every change", async () => {
    const hh = await setup();
    await hh.changes.seed(hh.store.db, {
      projectId: P1,
      id: changeId("c-1"),
      name: "add-login",
      stage: "not-started",
    });
    const s = await inReview(hh, {
      ...two(),
      amendments: [{ changeId: "c-1", note: "also cover #12", covers: [] }],
    });
    const comments = [{ target: "proposed/rate-limit", text: "Per route, please" }];
    const proposal = [
      shown("request-limit"),
      shown("per-ip-cap", { dependsOn: [{ proposed: 0 }] }),
    ];
    const words = { notes: "Keep the X header", comments, proposal };
    must(await approveReview(hh.deps, s.id, undefined, words));
    expect((await hh.changes.changes(hh.store.db)).map((c) => c.context.notes)).toEqual([
      ["Keep the X header", "Comment: Per route, please"],
      ["Keep the X header"],
    ]);
    expect(await hh.changes.notes(hh.store.db)).toEqual([
      { change_id: "c-1", note: "also cover #12" },
      { change_id: "c-1", note: "Keep the X header" },
    ]);
  });

  test("Comment reaches its change", async () => {
    const hh = await setup();
    const s = await inReview(hh, two());
    const comments = [{ target: "proposed/rate-limit", text: "Per route, please" }];
    const proposal = [
      shown("request-limit"),
      shown("per-ip-cap", { dependsOn: [{ proposed: 0 }] }),
    ];
    must(await approveReview(hh.deps, s.id, undefined, { comments, proposal }));
    const changes = await hh.changes.changes(hh.store.db);
    expect(changes.map((c) => [c.name, c.context.notes])).toEqual([
      ["request-limit", ["Comment: Per route, please"]],
      ["per-ip-cap", []],
    ]);
  });

  test("Approval without words", async () => {
    const hh = await setup();
    await hh.changes.seed(hh.store.db, {
      projectId: P1,
      id: changeId("c-1"),
      name: "add-login",
      stage: "not-started",
    });
    const s = await inReview(
      hh,
      brief({ amendments: [{ changeId: "c-1", note: "also cover #12", covers: [] }] }),
    );
    must(await approveReview(hh.deps, s.id));
    const [created] = await hh.changes.changes(hh.store.db);
    const { context } = present(created, "created change");
    expect(context.summary).toContain("Intent of rate-limit");
    expect(context.references).toContain("issue#12@v1");
    expect(context.notes).toEqual([]);
    expect(await hh.changes.notes(hh.store.db)).toEqual([
      { change_id: "c-1", note: "also cover #12" },
    ]);
  });

  test("No change to receive the notes", async () => {
    const hh = await setup();
    const s = await inReview(hh, { decisions: [], changes: [], noChangeReason: "already fixed" });
    const approved = must(await approveReview(hh.deps, s.id, undefined, { notes: "Thanks" }));
    expect(approved.state).toMatchObject({ outcome: { created: [], amended: [] } });
    expect(await hh.changes.changes(hh.store.db)).toEqual([]);
    expect(await hh.changes.notes(hh.store.db)).toEqual([]);
  });
});
