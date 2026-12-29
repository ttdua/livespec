import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ChangeId, type DomainEvent } from "@livespec/contracts";
import { scenarioReferenceId } from "@livespec/durable-docs/server";
import type { SessionView } from "@livespec/session-pool/server";
import {
  create,
  moveTo,
  P1,
  must,
  started,
} from "../../../packages/changes/tests/server/test-support.ts";
import {
  approveReview,
  brief,
  inReview,
  open,
  requestReviewChanges,
} from "../../../packages/shapings/tests/server/test-support.ts";
import {
  timelineStepId,
  type ChangeBody,
  type RelatedGroup,
  type SessionBody,
  type ShapingBody,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";
import { itemVersion, type ItemView } from "../../../apps/web/src/lib/features/dialogs/domain.ts";
import { createTimelineStamps } from "../../../apps/web/src/lib/features/timelines/server/timeline-stamps.ts";
import { scenario } from "../specs/support.ts";
import { inputOf, poolSession, setupTimelines, type TimelinesHarness } from "./service-support.ts";
import { at, receipt, requestOf, roundOf, surveyOf, unitOf, unitSubject } from "./support.ts";

let h: TimelinesHarness | undefined;
afterEach(async () => {
  await h?.dispose();
  h = undefined;
});
async function setup(...args: Parameters<typeof setupTimelines>): Promise<TimelinesHarness> {
  h = await setupTimelines(...args);
  return h;
}

const globalCap = {
  claim: "The cap is global",
  status: "confirmed",
  evidence: [{ kind: "file", path: "src/limits/check.ts", line: 12 }],
};

type Bodies = { change: ChangeBody; shaping: ShapingBody; session: SessionBody };

const changeSession = (id: ChangeId, session: string, over: Partial<SessionView> = {}) =>
  poolSession(session, { subject: { kind: "change", id }, ...over });
const ownUnit = (id: ChangeId, ...args: Parameters<typeof unitOf>) => ({
  ...unitOf(...args),
  changeId: id,
});

/** The item with its body typed by the kind under test. */
async function itemOf<K extends keyof Bodies>(
  t: TimelinesHarness,
  kind: K,
  id: string,
): Promise<ItemView<Bodies[K]>> {
  const item = await t.service.item({ kind, id });
  if (item === null) throw new Error(`no item ${kind}:${id}`);
  // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- the body type follows from the kind asked for
  return { ...item, body: item.body as Bodies[K] };
}
const titles = (groups: readonly RelatedGroup[], label: string) =>
  groups
    .find((g) => g.label === label)
    ?.items.map((i) => (i.kind === "dialog" ? i.title : i.label));

describe("reads", () => {
  const ITEM_READS = {
    "changes.get": 1,
    "changes.timeline": 1,
    "changes.listChanges": 1,
    "units.listUnits": 1,
    "reviews.listFindings": 1,
    "fixLoop.attempts": 1,
    "requests.listByItem": 1,
    "docs.delta": 1,
    "docs.living": 1,
    "pool.listSessions": 1,
    "scouts.listBySubject": 1,
    "shapings.changeIssues": 1,
    "shapings.listShapings": 1,
  };
  const TIMELINE_READS = {
    "changes.get": 1,
    "changes.timeline": 1,
    "units.listUnits": 1,
    "reviews.listFindings": 1,
    "fixLoop.attempts": 1,
    "requests.listByItem": 1,
    "pool.listSessions": 1,
    "packs.flows": 1,
  };

  for (const [size, count] of [
    ["small", { steps: 3, units: 1, rounds: 0, sessions: 1 }],
    ["large", { steps: 60, units: 20, rounds: 40, sessions: 10 }],
  ] as const) {
    test(`a ${size} change makes one read of each module`, async () => {
      const t = await setup();
      const change = await started(t.ch, "per-ip-cap");
      while ((await t.ch.service.timeline(change.id)).length < count.steps) {
        must(await t.ch.service.pause(change.id, "user"));
        must(await t.ch.service.resume(change.id, "user"));
      }
      t.data.units = Array.from({ length: count.units }, (_, i) =>
        ownUnit(change.id, `u${i}`, `unit-${i}`),
      );
      t.data.rounds = Array.from({ length: count.rounds }, (_, i) =>
        roundOf(`r${i}`, i, { changeId: change.id }),
      );
      t.data.sessions = Array.from({ length: count.sessions }, (_, i) =>
        changeSession(change.id, `s${i}`),
      );
      const ref = { kind: "change", id: change.id } as const;
      expect(await t.callsOf(() => t.service.item(ref))).toEqual(ITEM_READS);
      expect(await t.callsOf(() => t.service.timeline(ref))).toEqual(TIMELINE_READS);
      expect(await t.callsOf(() => t.service.version(ref))).toEqual({ "changes.get": 1 });
    });
  }

  test("a Shaping and a session make a fixed number of reads", async () => {
    const t = await setup();
    const shaping = await open(t.sh);
    const ref = { kind: "shaping", id: shaping.id } as const;
    expect(await t.callsOf(() => t.service.item(ref))).toEqual({
      "shapings.get": 1,
      "pool.listSessions": 1,
      "scouts.listBySubject": 1,
      "changes.listChanges": 1,
    });
    expect(await t.callsOf(() => t.service.timeline(ref))).toEqual({
      "shapings.get": 1,
      "shapings.timeline": 1,
      "requests.listByItem": 1,
    });
    t.data.sessions = [poolSession("s1")];
    expect(await t.callsOf(() => t.service.item({ kind: "session", id: "s1" }))).toEqual({
      "pool.session": 1,
      "pool.listSessions": 1,
      "changes.listChanges": 1,
      "units.listUnits": 1,
      "reviews.listFindings": 1,
      "fixLoop.attempts": 1,
      "scouts.listBySubject": 1,
    });
  });
});

describe("version", () => {
  test("the view's version is read before its data", async () => {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    const ref = { kind: "change", id: change.id } as const;
    const before = await t.service.version(ref);
    t.data.flows = async () => {
      must(await t.ch.service.pause(change.id, "user"));
      return [];
    };
    expect(must(await t.service.timeline(ref)).version).toBe(before ?? "");
    expect(await t.service.version(ref)).not.toBe(before);
  });

  test("a change that moves before its stamp is read is read again", async () => {
    const { ch, stamps } = await setup();
    const change = await started(ch, "per-ip-cap");
    let pauseAfterRead = true;
    const t = await setupTimelines({
      changes: {
        ...ch.service,
        get: async (id) => {
          const found = await ch.service.get(id);
          if (pauseAfterRead) {
            pauseAfterRead = false;
            must(await ch.service.pause(id, "user"));
          }
          return found;
        },
      },
      stamps,
    });
    const { body, version } = await itemOf(t, "change", change.id);
    expect(body.actions).toContain("resume");
    expect(version).toBe((await t.service.version({ kind: "change", id: change.id })) ?? "");
    await t.dispose();
  });

  test("the item of a change and of a Shaping has the version of its reference", async () => {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    const { version } = must(await t.ch.service.get(change.id));
    expect(version).toBeGreaterThan(1);
    expect((await itemOf(t, "change", change.id)).itemVersion).toBe(version);
    const shaping = await open(t.sh);
    must(await t.sh.service.recordFindings(shaping.id, [globalCap], "agent"));
    expect((await itemOf(t, "shaping", shaping.id)).itemVersion).toBe(2);
  });

  test("a Shaping that moves while it is read gives the version of the data shown", async () => {
    const { sh } = await setup();
    const stamps = createTimelineStamps(sh.bus, "e");
    const shaping = await open(sh);
    let recordAfterRead = true;
    const t = await setupTimelines({
      shapings: {
        ...sh.service,
        get: async (id) => {
          const found = await sh.service.get(id);
          if (recordAfterRead) {
            recordAfterRead = false;
            must(await sh.service.recordFindings(id, [globalCap], "agent"));
          }
          return found;
        },
      },
      stamps,
    });
    const item = await itemOf(t, "shaping", shaping.id);
    expect(item.body.findings.map((f) => f.claim)).toEqual([globalCap.claim]);
    expect(item.itemVersion).toBe(2);
    stamps.dispose();
    await t.dispose();
  });

  test("an item that is gone has no version", async () => {
    const t = await setup();
    for (const kind of ["change", "shaping", "session", "unit"]) {
      expect(await t.service.version({ kind, id: "nope" })).toBeNull();
    }
  });
});

describe("unknown items", () => {
  for (const id of ["nope", "", "not an id"]) {
    test(`"${id}" is not found`, async () => {
      const t = await setup();
      for (const kind of ["change", "shaping", "session", "unit"]) {
        expect(await t.service.item({ kind, id })).toBeNull();
      }
      for (const kind of ["change", "shaping"] as const) {
        const read = await t.service.timeline({ kind, id });
        expect(read.ok ? "ok" : read.error.code).toBe("not-found");
      }
    });
  }

  test("malformed and unknown timeline steps are not found", async () => {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    const shaping = await open(t.sh);
    for (const id of [
      "",
      "change",
      `change~${change.id}`,
      `change~${change.id}~`,
      `change~${change.id}~x1`,
      `change~${change.id}~s999`,
      `unit~${change.id}~s1`,
      "change~nope~s1",
      `shaping~${shaping.id}~s999`,
      "shaping~nope~s1",
    ]) {
      expect(await t.service.detail(id)).toBeNull();
    }
  });
});

describe("change", () => {
  test("Change dialog opens", async () => {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    const item = await itemOf(t, "change", change.id);
    expect(item.title).toBe("per-ip-cap");
    expect(item.body).toMatchObject({ projectId: "p1", actions: ["pause", "new-session"] });
    expect(item.body.status).not.toBe("");
    expect(item.body.groups.map((g) => g.label)).toEqual([
      "Spec delta",
      "Units",
      "Requests",
      "Review",
      "Sessions",
      "Origin",
      "Dependencies",
    ]);
  });

  test("Interrupt is offered while the main session runs", async () => {
    const t = await setup();
    const { id } = await started(t.ch, "per-ip-cap");
    const main = await t.ch.service.mainSession(id);
    if (main === undefined) throw new Error("no main");
    t.data.sessions = [
      changeSession(id, "earlier", { state: "closed", createdAt: at(0), current: false }),
      changeSession(id, main, { state: "running" }),
    ];
    expect((await itemOf(t, "change", id)).body.actions).toEqual([
      "pause",
      "interrupt",
      "new-session",
    ]);
  });

  test("a dependency is named in the reasons and in both dialogs", async () => {
    const t = await setup();
    const base = await create(t.ch, "base");
    const child = await create(t.ch, "child", { dependsOn: [base.id] });
    const { body } = await itemOf(t, "change", child.id);
    expect(titles(body.groups, "Dependencies")).toEqual(["base"]);
    const other = await itemOf(t, "change", base.id);
    expect(titles(other.body.groups, "Dependencies")).toEqual(["child"]);
  });

  test("Labels of sessions", async () => {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    const [impl, scout] = [idOf("session", "impl"), idOf("session", "scout")];
    t.data.sessions = [
      changeSession(change.id, "scout", { role: "scout", createdAt: at(3) }),
      changeSession(change.id, "impl", { role: "implementer", createdAt: at(2) }),
      changeSession(change.id, "main", { createdAt: at(1) }),
    ];
    t.data.units = [
      ownUnit(change.id, "u1", "client-ip", {
        receipts: [receipt("start", 1, 2, { sessionId: impl })],
      }),
    ];
    t.data.surveys = [
      {
        id: scout,
        taskId: "task-of-scout",
        projectId: change.projectId,
        subject: { kind: "change", changeId: change.id },
        dispatcher: idOf("session", "main"),
        task: "Survey the rate limiter\nin detail",
        findings: [],
        state: { kind: "open" },
        version: 1,
        openedAt: at(3),
      },
    ];
    const { body } = await itemOf(t, "change", change.id);
    const labels = ["scout · Survey the rate limiter", "implementer · client-ip", "main"];
    expect(titles(body.groups, "Sessions")).toEqual(labels);
    const own = await Promise.all(["scout", "impl", "main"].map((id) => itemOf(t, "session", id)));
    expect(own.map((i) => [i.title, i.body.label])).toEqual(labels.map((l) => [l, l]));
    expect(JSON.stringify([body, own])).not.toContain("task-of-");
  });

  test("successors of a scout and a reviewer are labelled in both dialogs", async () => {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    const successor = (id: string, role: SessionView["role"]) => [
      changeSession(change.id, id, { role, state: "failed" }),
      changeSession(change.id, `${id}-again`, { role, taskId: `task-of-${id}` }),
    ];
    t.data.sessions = [...successor("scout", "scout"), ...successor("rev", "reviewer")];
    t.data.units = [ownUnit(change.id, "u1", "client-ip")];
    t.data.rounds = [
      roundOf("r1", 2, {
        changeId: change.id,
        subject: unitSubject("u1"),
        reviewerSession: idOf("session", "rev"),
      }),
    ];
    t.data.surveys = [
      { ...surveyOf("scout", "Survey"), subject: { kind: "change", changeId: change.id } },
    ];
    const { body } = await itemOf(t, "change", change.id);
    expect(titles(body.groups, "Sessions")?.toSorted()).toEqual([
      "reviewer · client-ip",
      "reviewer · client-ip",
      "scout · Survey",
      "scout · Survey",
    ]);
    expect((await itemOf(t, "session", "scout-again")).title).toBe("scout · Survey");
    expect((await itemOf(t, "session", "rev-again")).title).toBe("reviewer · client-ip");
  });

  test("a running implementer of the fix loop is named and opened by its attempt", async () => {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    await moveTo(t.ch, change.id, "build");
    const sessionId = idOf("session", "impl");
    t.data.sessions = [changeSession(change.id, "impl", { role: "implementer", state: "running" })];
    const openedAt = new Date(Date.now() + 60_000);
    const start = receipt("start", 1, 0, { at: openedAt });
    t.data.units = [
      ownUnit(change.id, "u1", "client-ip", { status: "running", receipts: [start] }),
    ];
    t.data.attempts = [
      {
        unitId: idOf("unit", "u1"),
        changeId: change.id,
        budgetFrom: 0,
        round: 1,
        sessionId,
        taskId: "task-of-impl",
        openedAt,
      },
    ];
    const { body } = await itemOf(t, "change", change.id);
    expect(titles(body.groups, "Sessions")).toEqual(["implementer · client-ip"]);
    expect((await itemOf(t, "session", "impl")).title).toBe("implementer · client-ip");
    const view = must(await t.service.timeline({ kind: "change", id: change.id }));
    const steps = view.rows.flatMap((r) => r.units.flatMap((u) => u.steps));
    expect(steps.map((s) => [s.name, s.outcome, s.sessionId])).toEqual([
      ["implement", "running", "impl"],
    ]);
    t.data.sessions = [];
    const reserved = must(await t.service.timeline({ kind: "change", id: change.id }));
    expect(reserved.rows.flatMap((r) => r.units.flatMap((u) => u.steps))).toMatchObject([
      { name: "implement", outcome: "running" },
    ]);
    expect(JSON.stringify(reserved)).not.toContain("sessionId");
  });

  test("the timeline shows the rows and the phases still expected", async () => {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    await moveTo(t.ch, change.id, "build");
    const view = must(await t.service.timeline({ kind: "change", id: change.id }));
    expect(view.rows.filter((r) => r.kind === "phase").map((r) => [r.title, r.outcome])).toEqual([
      ["Define", "done"],
      ["Plan", "done"],
      ["Build", "current"],
    ]);
    expect(view.expected.map((p) => p.label)).toEqual(["Review", "Ship"]);
  });

  test("a pinned flow that cannot be read leaves the rows and no expected phase", async () => {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    t.data.flows = async () => {
      throw new Error("bad manifest");
    };
    const view = must(await t.service.timeline({ kind: "change", id: change.id }));
    expect(view.rows.length).toBeGreaterThan(0);
    expect(view.expected).toEqual([]);
  });

  test("a phase row gives its entry text, also from an earlier main session", async () => {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    const step = (await t.ch.service.timeline(change.id)).find((s) => s.kind === "phase-entered");
    t.data.sessions = [
      changeSession(change.id, "impl", { role: "implementer" }),
      changeSession(change.id, "old", { state: "closed" }),
      changeSession(change.id, "new", { generation: 2 }),
    ];
    const key = `change:${change.id}:phase:define:1`;
    t.data.inputs = [
      inputOf(idOf("session", "old"), key, "Define the change"),
      inputOf(idOf("session", "impl"), key, "Not the main session"),
    ];
    const id = timelineStepId({ kind: "change", id: change.id }, `s${step?.seq}`);
    const item = await t.service.detail(id);
    expect(item?.ref).toEqual({ kind: "timeline-step", id });
    expect(item?.version).toBe((await t.service.version({ kind: "change", id: change.id })) ?? "");
    expect(item?.body).toMatchObject({ brief: [{ kind: "text", text: "Define the change" }] });
    expect(await t.callsOf(() => t.service.detail(id))).toMatchObject({ "pool.listSessions": 1 });
  });

  test("a phase entered again gives the entry of its own iteration", async () => {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    await moveTo(t.ch, change.id, "build");
    must(await t.ch.service.returnToPhase(change.id, { phaseId: "define", reason: "r" }, "agent"));
    const again = (await t.ch.service.timeline(change.id)).findLast((s) => s.phaseId === "define");
    t.data.sessions = [changeSession(change.id, "main")];
    t.data.inputs = [1, 2].map((n) =>
      inputOf(idOf("session", "main"), `change:${change.id}:phase:define:${n}`, `entry ${n}`),
    );
    const id = timelineStepId({ kind: "change", id: change.id }, `s${again?.seq}`);
    expect((await t.service.detail(id))?.body).toMatchObject({ brief: [{ text: "entry 2" }] });
  });

  test("a request row's detail reads the timeline's modules only", async () => {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    t.data.requests = [requestOf("rq1", 2, { subject: { kind: "change", changeId: change.id } })];
    const id = timelineStepId({ kind: "change", id: change.id }, "q~rq1");
    expect((await t.service.detail(id))?.body).toMatchObject({
      brief: [{ text: "Which address?" }, { text: "The cap needs it" }],
    });
    expect(Object.keys(await t.callsOf(() => t.service.detail(id))).toSorted()).toEqual([
      "changes.get",
      "changes.timeline",
      "fixLoop.attempts",
      "pool.listSessions",
      "requests.listByItem",
      "reviews.listFindings",
      "units.listUnits",
    ]);
  });
});

describe("a busy session", () => {
  const sessionId = idOf("session", "busy");
  const eventOf = (over: Pick<DomainEvent, "type" | "payload">) =>
    // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- the pair of type and payload is the caller's
    ({ id: idOf("event", over.type), occurredAt: at(1), projectId: P1, ...over }) as DomainEvent;

  /** An open session dialog; `after` reads what its panels read once `event` was published. */
  async function openSession() {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    t.data.sessions = [changeSession(change.id, "busy", { state: "running" })];
    const ref = { kind: "session", id: sessionId } as const;
    let shown = await t.service.version(ref);
    return {
      after: (event: DomainEvent) =>
        t.callsOf(async () => {
          await t.ch.bus.publish([event]);
          const latest = await t.service.version(ref);
          if (latest !== shown) await t.service.activity(sessionId);
          if (itemVersion(latest) !== itemVersion(shown)) {
            await t.service.item(ref);
            await t.service.inputs(sessionId);
          }
          shown = latest;
        }),
    };
  }

  test("an activity token reads the newest activity page and nothing else", async () => {
    const dialog = await openSession();
    const event = eventOf({ type: "session.activity", payload: { sessionId, version: 1 } });
    // One read of the session for the version, one with the page.
    const reads = { "pool.session": 2, "pool.latestActivity": 1 };
    expect(await dialog.after(event)).toEqual(reads);
    expect(await dialog.after(event)).toEqual(reads);
  });

  test("a change of its state or Inputs reads the item and the Inputs again", async () => {
    const dialog = await openSession();
    const inputId = idOf("input", "i1");
    for (const event of [
      eventOf({ type: "input.queued", payload: { sessionId, inputId } }),
      eventOf({ type: "input.state-changed", payload: { sessionId, inputId, state: "read" } }),
      eventOf({
        type: "session.state-changed",
        payload: { sessionId, state: "idle", changeId: idOf("change", "c1") },
      }),
    ]) {
      expect(await dialog.after(event)).toMatchObject({ "inputs.list": 1, "units.listUnits": 1 });
    }
  });
});

test("a dialog shows only what belongs to its own item", async () => {
  const t = await setup();
  const [mine, other] = [await started(t.ch, "mine"), await started(t.ch, "other")];
  const [shaping, otherShaping] = [await open(t.sh), await open(t.sh, { title: "Other" })];
  const owners = [
    { name: "mine", change: mine, shaping },
    { name: "other", change: other, shaping: otherShaping },
  ];
  t.data.units = owners.map((o) => ownUnit(o.change.id, `u-${o.name}`, `unit-${o.name}`));
  t.data.rounds = owners.map((o) =>
    roundOf(`r-${o.name}`, 2, {
      changeId: o.change.id,
      subject: { kind: "unit", unitId: idOf("unit", `u-${o.name}`) },
      reviewerSession: idOf("session", `s-${o.name}`),
    }),
  );
  t.data.requests = owners.flatMap((o) => [
    requestOf(`rq-${o.name}`, 2, {
      ask: `ask ${o.name}`,
      subject: { kind: "change", changeId: o.change.id },
    }),
    requestOf(`rs-${o.name}`, 2, {
      ask: `review ${o.name}`,
      subject: { kind: "shaping", shapingId: o.shaping.id },
    }),
  ]);
  t.data.sessions = owners.flatMap((o) => [
    changeSession(o.change.id, `s-${o.name}`, { role: "reviewer" }),
    poolSession(`x-${o.name}`, { role: "shaping", subject: { kind: "shaping", id: o.shaping.id } }),
  ]);
  t.data.delta = owners.map((o, seq) => ({
    changeId: o.change.id,
    projectId: o.change.projectId,
    itemId: idOf("doc", `d-${o.name}`),
    kind: "product",
    op: "add",
    baseVersion: null,
    content: { text: o.name },
    requirementBases: null,
    seq,
  }));
  const { body } = await itemOf(t, "change", mine.id);
  expect(titles(body.groups, "Spec delta")).toEqual(["Product (add)"]);
  expect(titles(body.groups, "Units")).toEqual(["unit-mine"]);
  expect(titles(body.groups, "Requests")).toEqual(["ask mine"]);
  expect(titles(body.groups, "Review")).toHaveLength(1);
  expect(titles(body.groups, "Sessions")).toEqual(["reviewer · unit-mine"]);
  const session = await itemOf(t, "session", "s-mine");
  expect([session.title, titles(session.body.groups, "Change")]).toEqual([
    "reviewer · unit-mine",
    ["mine"],
  ]);
  const refs = (await itemOf(t, "shaping", shaping.id)).body.groups
    .find((g) => g.label === "Sessions")
    ?.items.map((i) => (i.kind === "dialog" ? i.ref.id : i.ref));
  expect(refs).toEqual(["x-mine"]);
  for (const [ref, asked] of [
    [{ kind: "change", id: mine.id }, "ask mine"],
    [{ kind: "shaping", id: shaping.id }, "review mine"],
  ] as const) {
    const { rows } = must(await t.service.timeline(ref));
    const asks = rows.flatMap((row) => row.children).filter((row) => row.kind === "request");
    expect(asks.map((row) => row.note)).toEqual([asked]);
  }
});

describe("Shaping", () => {
  test("Shaping dialog opens", async () => {
    const t = await setup();
    const shaping = await open(t.sh);
    must(await t.sh.service.recordFindings(shaping.id, [globalCap], "agent"));
    t.data.sessions = [
      poolSession("sh-s", {
        role: "shaping",
        state: "running",
        subject: { kind: "shaping", id: shaping.id },
      }),
    ];
    const { title, body } = await itemOf(t, "shaping", shaping.id);
    expect(title).toBe("Rate limits");
    expect(body).toMatchObject({ projectId: "p1", actions: [], reasons: [] });
    expect(body.findings).toEqual([
      {
        seq: 1,
        claim: "The cap is global",
        status: "confirmed",
        evidence: ["src/limits/check.ts:12"],
      },
    ]);
    expect(body.outcome).toBeUndefined();
    expect(titles(body.groups, "Sources")).toEqual(["#12 Issue 12"]);
    expect(titles(body.groups, "Sessions")).toEqual(["shaping"]);
  });

  test("Living spec item as a source", async () => {
    const t = await setup();
    t.data.living = [
      {
        id: idOf("doc", "r1"),
        kind: "requirement",
        version: 1,
        content: {
          capabilityId: idOf("doc", "c1"),
          name: "Cap per IP",
          text: "",
          position: 1,
          scenarios: [],
        },
      },
    ];
    const source = (ref: string) => ({ kind: "reference", ref, version: "1" });
    const shaping = await open(t.sh, {
      sources: [source("requirement/r1"), source("document/term:gone")],
    });
    const calls = await t.callsOf(async () => {
      const { body } = await itemOf(t, "shaping", shaping.id);
      expect(titles(body.groups, "Sources")).toEqual(["Cap per IP", "Document"]);
    });
    expect(calls["docs.living"]).toBe(1);
  });

  test("Living scenario as a source", async () => {
    const t = await setup();
    const id = idOf("doc", "r1");
    t.data.living = [
      {
        id,
        kind: "requirement",
        version: 1,
        content: {
          capabilityId: idOf("doc", "c1"),
          name: "Cap per IP",
          text: "",
          position: 1,
          scenarios: [scenario, { ...scenario, name: " " }],
        },
      },
    ];
    const source = (name: string) => ({
      kind: "reference",
      ref: `scenario/${scenarioReferenceId(id, name)}`,
      version: "1",
    });
    const shaping = await open(t.sh, { sources: [source("Over cap"), source(" ")] });
    const calls = await t.callsOf(async () => {
      const { body } = await itemOf(t, "shaping", shaping.id);
      expect(titles(body.groups, "Sources")).toEqual(["Over cap", "Scenario"]);
    });
    expect(calls["docs.living"]).toBe(1);
  });

  test("a scenario source written as a chip writes it has its name", async () => {
    const t = await setup();
    const id = idOf("doc", "r1");
    t.data.living = [
      {
        id,
        kind: "requirement",
        version: 1,
        content: {
          capabilityId: idOf("doc", "c1"),
          name: "Cap per IP",
          text: "",
          position: 1,
          scenarios: [scenario],
        },
      },
    ];
    const encoded = encodeURIComponent(scenarioReferenceId(id, scenario.name));
    const source = { kind: "reference", ref: `scenario/${encoded}`, version: "1" };
    const shaping = await open(t.sh, { sources: [source] });
    const { body } = await itemOf(t, "shaping", shaping.id);
    expect(titles(body.groups, "Sources")).toEqual(["Over cap"]);
  });

  test("a Shaping without a spec source reads no docs", async () => {
    const t = await setup();
    const shaping = await open(t.sh);
    const calls = await t.callsOf(() => itemOf(t, "shaping", shaping.id));
    expect(Object.keys(calls).filter((call) => call.startsWith("docs."))).toEqual([]);
  });

  test("Outcome links the changes", async () => {
    const t = await setup();
    const shaping = await inReview(t.sh, brief());
    const approved = must(await approveReview(t.sh.deps, shaping.id));
    if (approved.state.stage !== "approved") throw new Error("not approved");
    const [created] = approved.state.outcome.created;
    const { body } = await itemOf(t, "shaping", shaping.id);
    expect(body.outcome).toEqual({
      kind: "approved",
      changes: [{ label: created?.name ?? "", ref: `ref:change/${created?.id}@1` }],
    });
    expect(titles(body.groups, "Changes")).toEqual([created?.name ?? ""]);
  });

  test("a declined Shaping shows its reason and no action", async () => {
    const t = await setup();
    const shaping = await open(t.sh);
    must(await t.sh.service.decline(shaping.id, "out of scope", "user"));
    const { body } = await itemOf(t, "shaping", shaping.id);
    expect(body).toMatchObject({
      outcome: { kind: "declined", reason: "out of scope" },
      actions: [],
    });
  });

  test("Request-changes round is a new row and its detail opens", async () => {
    const t = await setup();
    const shaping = await inReview(t.sh);
    must(await requestReviewChanges(t.sh.deps, shaping.id, "split the cap"));
    must(await t.sh.service.submitBrief(shaping.id, brief(), "agent"));
    const ref = { kind: "shaping", id: shaping.id } as const;
    const view = must(await t.service.timeline(ref));
    expect(view.expected).toEqual([]);
    expect(view.rows.slice(-3).map((r) => [r.title, r.note])).toEqual([
      ["Brief submitted", undefined],
      ["Changes requested", "split the cap"],
      ["Brief submitted (2)", undefined],
    ]);
    const key = view.rows.at(-2)?.key ?? "";
    expect((await t.service.detail(timelineStepId(ref, key)))?.body).toMatchObject({
      report: [{ kind: "text", text: "split the cap" }],
    });
  });
});

describe("session", () => {
  test("Session opens from the change", async () => {
    const t = await setup();
    const change = await started(t.ch, "per-ip-cap");
    t.data.sessions = [
      poolSession("s1", {
        subject: { kind: "change", id: change.id },
        held: true,
        endedAt: at(9),
      }),
    ];
    const { body } = await itemOf(t, "session", "s1");
    expect(body).toMatchObject({
      projectId: "p1",
      role: "main",
      state: "idle",
      agent: "agent-a",
      model: "model-a",
      effort: "high",
      startedAt: at(1).toISOString(),
      endedAt: at(9).toISOString(),
      held: true,
      canStop: false,
    });
    expect(titles(body.groups, "Change")).toEqual(["per-ip-cap"]);
  });

  test("a pending Shaping scout has no model and can be stopped", async () => {
    const t = await setup();
    const shaping = await open(t.sh);
    const subject = { kind: "shaping", id: shaping.id } as const;
    const over = { role: "scout", state: "pending", model: null, effort: null } as const;
    t.data.sessions = [poolSession("s1", { subject, ...over })];
    const { body } = await itemOf(t, "session", "s1");
    expect(body.canStop).toBe(true);
    expect([body.agent, body.model, body.effort, body.endedAt]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(titles(body.groups, "Shaping")).toEqual(["Rate limits"]);
  });
});
