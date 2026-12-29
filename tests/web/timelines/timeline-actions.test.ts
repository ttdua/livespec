import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import type { SessionView, ShapingSessions } from "@livespec/session-pool/server";
import { createBed, type Bed } from "@livespec/session-pool/testing";
import {
  codeOf,
  create,
  moveTo,
  must,
  rowOf,
  setupChanges,
  started,
  type Harness as ChangesHarness,
} from "../../../packages/changes/tests/server/test-support.ts";
import {
  mainRequest,
  openIdle,
  scoutRequest,
  shapingRequest,
  stateOf,
} from "../../../packages/session-pool/tests/testing/support.ts";
import {
  open as openShaping,
  setupShapings,
  type Harness as ShapingsHarness,
} from "../../../packages/shapings/tests/server/test-support.ts";
import type { ActionId } from "../../../apps/web/src/lib/features/timelines/domain.ts";
import {
  createTimelineActions,
  type TimelineActionsDeps,
} from "../../../apps/web/src/lib/features/timelines/server/timeline-actions.ts";
import { poolSession } from "./service-support.ts";

let ch: ChangesHarness | undefined;
let sh: ShapingsHarness | undefined;
let bed: Bed | undefined;
afterEach(async () => {
  await ch?.dispose();
  await sh?.dispose();
  await bed?.pool.dispose();
  await bed?.dispose();
  ch = sh = bed = undefined;
});

type EnsureOutcome = Awaited<ReturnType<ShapingSessions["ensure"]>>;

async function setup(over: Partial<TimelineActionsDeps> = {}) {
  ch = await setupChanges();
  sh = await setupShapings();
  const world = {
    /** What the pool knows. */
    sessions: [] as SessionView[],
    /** What `ensure` answers call by call; `opened` once used up. */
    ensure: [] as EnsureOutcome[],
    ensured: [] as unknown[],
  };
  const actions = createTimelineActions({
    changes: ch.service,
    shapings: sh.service,
    pool: {
      session: async (id) => world.sessions.find((s) => s.id === id),
      listSessions: async () => world.sessions,
      close: async () => ({ ok: true, value: undefined }),
    },
    shapingSessions: {
      ensure: async (id, opts) => {
        world.ensured.push([id, opts]);
        return world.ensure.shift() ?? "opened";
      },
    },
    ...over,
  });
  return { ch, sh, world, actions };
}

const ref = (id: string) => ({ kind: "change", id }) as const;
const lastStep = async (h: ChangesHarness, id: ChangeId) => (await h.service.timeline(id)).at(-1);
const messageOf = (r: { ok: true } | { ok: false; error: { message: string } }): string =>
  r.ok ? "" : r.error.message;

/** A started change whose main session the pool reports in `state`. */
async function runningChange(t: Awaited<ReturnType<typeof setup>>, state: SessionView["state"]) {
  const change = await started(t.ch, "per-ip-cap");
  const main = await t.ch.service.mainSession(change.id);
  if (main === undefined) throw new Error("no main session");
  t.world.sessions = [poolSession(main, { state })];
  return { id: change.id, main };
}

describe("change", () => {
  test("Pause and Resume from the dialog", async () => {
    const t = await setup();
    const { id } = await started(t.ch, "per-ip-cap");
    must(await t.actions.run(ref(id), "pause"));
    expect(await lastStep(t.ch, id)).toMatchObject({ kind: "paused", actor: "user" });
    must(await t.actions.run(ref(id), "resume"));
    expect(await lastStep(t.ch, id)).toMatchObject({ kind: "resumed", actor: "user" });
  });

  test("Change closed meanwhile", async () => {
    const t = await setup();
    const { id } = await started(t.ch, "per-ip-cap");
    await moveTo(t.ch, id, "ship");
    t.ch.gates.approve(id, "ship", 1);
    must(await t.ch.service.recordMerge(id, "abc"));
    const own = await t.ch.service.pause(id, "user");
    const refused = await t.actions.run(ref(id), "pause");
    expect(codeOf(refused)).toBe("refused");
    expect(messageOf(refused)).toBe(messageOf(own));
    for (const action of ["resume", "interrupt", "new-session"] as const) {
      expect(codeOf(await t.actions.run(ref(id), action))).toBe("refused");
    }
    expect(await lastStep(t.ch, id)).toMatchObject({ kind: "merged" });
  });

  test("Interrupt stops the turn", async () => {
    const t = await setup();
    const { id } = await runningChange(t, "running");
    must(await t.actions.run(ref(id), "interrupt"));
    expect(t.ch.sessions.interrupts).toEqual([id]);
    expect(await lastStep(t.ch, id)).toMatchObject({ kind: "interrupted", actor: "user" });
  });

  test("Interrupt without a running turn", async () => {
    const t = await setup();
    const { id } = await runningChange(t, "idle");
    const refused = await t.actions.run(ref(id), "interrupt");
    expect(codeOf(refused)).toBe("refused");
    expect(messageOf(refused)).toBe("the main session runs no turn");
    expect(t.ch.sessions.interrupts).toEqual([]);
    const kinds = (await t.ch.service.timeline(id)).map((s) => s.kind);
    expect(kinds).not.toContain("interrupted");
  });

  test("Interrupt of a replaced main session", async () => {
    const t = await setup();
    const { id, main } = await runningChange(t, "closed");
    t.ch.sessions.end(id);
    const successor = must(await t.ch.sessions.replaceEnded(id)).session;
    t.world.sessions = [
      poolSession(main, { state: "closed", current: false }),
      poolSession(successor, { state: "running" }),
    ];
    must(await t.actions.run(ref(id), "interrupt"));
    expect(t.ch.sessions.interrupts).toEqual([id]);
  });

  test("New session of a replaced main session", async () => {
    const t = await setup();
    const { id } = await runningChange(t, "idle");
    t.ch.sessions.end(id);
    must(await t.ch.sessions.replaceEnded(id));
    must(await t.actions.run(ref(id), "new-session"));
    expect(t.ch.sessions.sessionsOf(id)).toHaveLength(3);
    expect(await lastStep(t.ch, id)).toMatchObject({ kind: "session-replaced", actor: "user" });
  });

  test("Main session is replaced", async () => {
    const t = await setup();
    const { id, main } = await runningChange(t, "idle");
    must(await t.actions.run(ref(id), "new-session"));
    expect(t.ch.sessions.replaced).toEqual([id]);
    expect(await t.ch.service.mainSession(id)).not.toBe(main);
    expect(await lastStep(t.ch, id)).toMatchObject({ kind: "session-replaced", actor: "user" });
  });

  test("Missing main session is opened", async () => {
    const t = await setup();
    t.ch.sessions.failNext();
    const { id } = await started(t.ch, "per-ip-cap");
    const codes = async () => (await rowOf(t.ch, id)).status.reasons.map((r) => r.code);
    expect(await codes()).toContain("main-session-missing");
    must(await t.actions.run(ref(id), "new-session"));
    expect(t.ch.sessions.opened).toHaveLength(1);
    expect(await codes()).not.toContain("main-session-missing");
  });

  test("a second click while the action runs joins it", async () => {
    const t = await setup();
    const { id } = await runningChange(t, "running");
    for (const action of ["interrupt", "new-session"] as const) {
      const both = await Promise.all([
        t.actions.run(ref(id), action),
        t.actions.run(ref(id), action),
      ]);
      expect(both.map((r) => r.ok)).toEqual([true, true]);
    }
    expect(t.ch.sessions.interrupts).toHaveLength(1);
    const kinds = (await t.ch.service.timeline(id)).map((s) => s.kind);
    expect(kinds.filter((k) => k === "interrupted" || k === "session-replaced")).toEqual([
      "interrupted",
      "session-replaced",
    ]);
  });

  test("not started: every action is refused", async () => {
    const t = await setup();
    const { id } = await create(t.ch, "idle");
    for (const action of ["pause", "resume", "interrupt", "new-session"] as const) {
      expect(codeOf(await t.actions.run(ref(id), action))).toBe("refused");
    }
  });
});

test("Unknown item", async () => {
  const t = await setup();
  const every: readonly ActionId[] = ["pause", "resume", "interrupt", "new-session"];
  for (const kind of ["change", "shaping"] as const) {
    for (const id of ["nope", "", "not an id"]) {
      for (const action of every) {
        expect(codeOf(await t.actions.run({ kind, id }, action))).toBe("not-found");
      }
    }
  }
  expect(codeOf(await t.actions.stop("nope"))).toBe("not-found");
  expect(codeOf(await t.actions.stop("not an id"))).toBe("not-found");
});

describe("Shaping", () => {
  async function activeShaping() {
    const t = await setup();
    const { id } = await openShaping(t.sh);
    return { ...t, id, ref: { kind: "shaping", id } as const };
  }

  test("Shaping session after repeated failures", async () => {
    const t = await activeShaping();
    must(await t.actions.run(t.ref, "new-session"));
    expect(t.world.ensured).toEqual([[t.id, { retry: true }]]);
  });

  test("Shaping with a live session", async () => {
    const t = await activeShaping();
    t.world.ensure = ["live"];
    const refused = await t.actions.run(t.ref, "new-session");
    expect(codeOf(refused)).toBe("refused");
    expect(messageOf(refused)).toBe("the Shaping already has a session");
  });

  test("a session stored without its context is ensured once more", async () => {
    const t = await activeShaping();
    t.world.ensure = ["none"];
    const subject = { kind: "shaping", id: t.id } as const;
    t.world.sessions = [
      poolSession("old", { role: "shaping", state: "failed", subject }),
      poolSession("scout", { role: "scout", state: "running", subject }),
    ];
    expect(codeOf(await t.actions.run(t.ref, "new-session"))).toBe("refused");
    const call = [t.id, { retry: true }];
    expect(t.world.ensured).toEqual([call]);

    t.world.sessions.push(poolSession("next", { role: "shaping", state: "pending", subject }));
    t.world.ensure = ["none", "live"];
    must(await t.actions.run(t.ref, "new-session"));
    expect(t.world.ensured).toEqual([call, call, call]);

    t.world.ensure = ["none", "none"];
    expect(codeOf(await t.actions.run(t.ref, "new-session"))).toBe("refused");
  });

  test("a closed Shaping and the actions of a change are refused", async () => {
    const t = await activeShaping();
    for (const action of ["pause", "resume", "interrupt"] as const) {
      expect(codeOf(await t.actions.run(t.ref, action))).toBe("refused");
    }
    must(await t.sh.service.decline(t.id, "no", "user"));
    expect(codeOf(await t.actions.run(t.ref, "new-session"))).toBe("refused");
    expect(t.world.ensured).toEqual([]);
  });
});

describe("stop", () => {
  async function pooled() {
    bed = await createBed({
      sqlite: true,
      // A main session launches on a deep model, a scout on a basic one.
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
    });
    const t = await setup({ pool: bed.pool });
    return { bed, actions: t.actions };
  }

  test("Stop closes the subagent", async () => {
    const t = await pooled();
    const main = await openIdle(t.bed, mainRequest());
    const scout = await openIdle(t.bed, scoutRequest());
    const stopped = must(await t.actions.stop(scout));
    expect(stopped).toEqual({ kind: "change", id: idOf("change", "change-1") });
    expect([await stateOf(t.bed, scout), await stateOf(t.bed, main)]).toEqual(["closed", "idle"]);
    expect(must(await t.actions.stop(scout))).toEqual(stopped);
    expect(await stateOf(t.bed, scout)).toBe("closed");
  });

  test("Main session cannot be stopped", async () => {
    const t = await pooled();
    const main = await openIdle(t.bed, mainRequest());
    const shaping = await openIdle(t.bed, shapingRequest());
    for (const id of [main, shaping]) {
      expect(codeOf(await t.actions.stop(id))).toBe("refused");
      expect(await stateOf(t.bed, id)).toBe("idle");
    }
  });
});
