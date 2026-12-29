import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import {
  create,
  moveTo,
  must,
  present,
  setupChanges,
  started,
  type Harness,
} from "./test-support.ts";

let current: Harness | undefined;
const setup = async () => (current = await setupChanges());
afterEach(() => current?.dispose());

const FIRST = idOf("session", "main-session-1");
const SECOND = idOf("session", "main-session-2");

const rowsOf = async (h: Harness, id: ChangeId, kind: string) =>
  (await h.service.timeline(id)).filter((s) => s.kind === kind);

/** A started change whose main session ended after it read its briefing. */
async function endedChange(h: Harness) {
  const change = await started(h, "x");
  h.inputs.read(FIRST);
  h.sessions.end(change.id);
  return change;
}

const warnings = (h: Harness) => h.logger.logs.filter((l) => l.level !== "info");

describe("Main session at app start", () => {
  test("Failed resume is replaced", async () => {
    const h = await setup();
    const change = await endedChange(h);
    await h.service.continueMainSessions();
    expect(await h.service.mainSession(change.id)).toBe(SECOND);
    expect(h.sessions.sessionsOf(change.id)).toHaveLength(2);
    expect(h.inputs.inputs.filter((i) => i.sessionId === SECOND).map((i) => i.key)).toEqual([
      `change:${change.id}:context:${SECOND}`,
      `change:${change.id}:phase:define:1:${SECOND}`,
    ]);
    expect(h.incoming.handedOver).toContain(change.id);
    expect(await rowsOf(h, change.id, "session-replaced")).toMatchObject([
      { actor: "application" },
    ]);
  });

  test("the unread briefing of an ended session is not sent again", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.sessions.end(change.id);
    await h.service.continueMainSessions();
    expect(h.sessions.sessionsOf(change.id)).toHaveLength(2);
    expect(h.inputs.inputs).toHaveLength(2);
  });

  test("a successor gets the entry of the phase the change is in", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "plan");
    h.inputs.read(FIRST);
    h.sessions.end(change.id);
    await h.service.continueMainSessions();
    expect(h.inputs.inputs.filter((i) => i.sessionId === SECOND).map((i) => i.key)).toEqual([
      `change:${change.id}:context:${SECOND}`,
      `change:${change.id}:phase:plan:1:${SECOND}`,
    ]);
  });

  test("Session left starting", async () => {
    const h = await setup();
    const change = await endedChange(h);
    await h.service.continueMainSessions();
    await moveTo(h, change.id, "plan");
    await h.service.continueMainSessions();
    const plan = h.inputs.inputs.filter((i) => i.key.includes(":phase:plan:"));
    expect(plan.map((i) => i.sessionId)).toEqual([SECOND]);
  });

  test("Resumed session is kept", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.inputs.read(FIRST);
    const before = await h.service.timeline(change.id);
    const published = h.bus.published.length;
    await h.service.continueMainSessions();
    expect(h.sessions.sessionsOf(change.id)).toEqual([FIRST]);
    expect(await h.service.timeline(change.id)).toEqual(before);
    expect(h.bus.published).toHaveLength(published);
    expect(h.inputs.inputs).toHaveLength(2);
  });

  test("a live session that lacks its phase entry gets it", async () => {
    const h = await setup();
    const change = await create(h, "x");
    h.phaseEntries.failNext();
    must(await h.service.start(change.id, "user"));
    await h.service.continueMainSessions();
    expect(h.sessions.sessionsOf(change.id)).toEqual([FIRST]);
    expect(h.inputs.inputs.map((i) => i.key)).toEqual([
      `change:${change.id}:context`,
      `change:${change.id}:phase:define:1`,
    ]);
  });

  test("Start cut before its session", async () => {
    const h = await setup();
    const change = await create(h, "x");
    h.sessions.failNext();
    must(await h.service.start(change.id, "user"));
    await h.service.continueMainSessions();
    expect(h.inputs.inputs).toMatchObject([
      { sessionId: FIRST, key: `change:${change.id}:context` },
      { sessionId: FIRST, key: `change:${change.id}:phase:define:1` },
    ]);
    expect(await rowsOf(h, change.id, "session-opened")).toMatchObject([{ actor: "application" }]);
    expect(await rowsOf(h, change.id, "session-replaced")).toEqual([]);
  });

  test("changes that are not started or closed get no session", async () => {
    const h = await setup();
    const draft = await create(h, "draft");
    const closed = await endedChange(h);
    must(await h.service.abandon(closed.id, "user"));
    await h.service.continueMainSessions();
    expect(h.sessions.sessionsOf(draft.id)).toEqual([]);
    expect(h.sessions.sessionsOf(closed.id)).toEqual([FIRST]);
  });
});

describe("Limits of the app start step", () => {
  test("Successor ends too", async () => {
    const h = await setup();
    const change = await endedChange(h);
    await h.service.continueMainSessions();
    h.sessions.end(change.id);
    expect(h.sessions.sessionsOf(change.id)).toHaveLength(2);
    await h.service.continueMainSessions();
    expect(h.sessions.sessionsOf(change.id)).toHaveLength(3);
  });

  test("Stop before the opening was recorded", async () => {
    const h = await setup();
    const change = await create(h, "x");
    h.sessions.failNext();
    must(await h.service.start(change.id, "user"));
    must(await h.sessions.open({ projectId: change.projectId, changeId: change.id }));
    h.sessions.end(change.id);
    await h.service.continueMainSessions();
    expect(h.sessions.sessionsOf(change.id)).toEqual([FIRST, SECOND]);
    expect(h.inputs.inputs.map((i) => i.sessionId)).toEqual([SECOND, SECOND]);
    expect(must(await h.service.get(change.id)).state).toMatchObject({ mainSessionOpened: true });
    expect(await rowsOf(h, change.id, "session-opened")).toHaveLength(1);
    expect(await rowsOf(h, change.id, "session-replaced")).toEqual([]);
  });

  /** Two started changes whose main sessions have ended; the step takes the first one first. */
  async function twoEnded(h: Harness) {
    const refused = await started(h, "a");
    h.clock.advance(1000);
    const other = await started(h, "b");
    for (const { id } of [refused, other]) h.sessions.end(id);
    return { refused, other };
  }

  test("One change fails", async () => {
    const h = await setup();
    const { refused, other } = await twoEnded(h);
    h.sessions.failNext();
    await h.service.continueMainSessions();
    expect(h.sessions.sessionsOf(refused.id)).toHaveLength(1);
    expect(h.sessions.sessionsOf(other.id)).toHaveLength(2);
    expect(warnings(h)).toEqual([
      {
        level: "warn",
        msg: "changes port call failed",
        fields: {
          call: "MainSessions.replaceEnded",
          code: "unavailable",
          changeId: refused.id,
          projectId: refused.projectId,
        },
      },
    ]);
  });

  test("a change whose step throws is logged and does not stop the others", async () => {
    const h = await setup();
    const { refused, other } = await twoEnded(h);
    const replaceEnded = h.sessions.replaceEnded.bind(h.sessions);
    h.sessions.replaceEnded = async (id) => {
      if (id === refused.id) throw new TypeError("secret text");
      return replaceEnded(id);
    };
    await h.service.continueMainSessions();
    expect(h.sessions.sessionsOf(other.id)).toHaveLength(2);
    expect(warnings(h)).toEqual([
      {
        level: "error",
        msg: "main session not continued",
        fields: { changeId: refused.id, error: "TypeError" },
      },
    ]);
  });

  test("a change abandoned after it was listed gets no session", async () => {
    const h = await setup();
    const { refused: first, other } = await twoEnded(h);
    const replaceEnded = h.sessions.replaceEnded.bind(h.sessions);
    h.sessions.replaceEnded = async (id) => {
      must(await h.service.abandon(other.id, "user"));
      return replaceEnded(id);
    };
    await h.service.continueMainSessions();
    expect(h.sessions.sessionsOf(first.id)).toHaveLength(2);
    expect(h.sessions.sessionsOf(other.id)).toHaveLength(1);
    expect(warnings(h)).toEqual([]);
  });

  test("a refused replacement row is logged with its change and code", async () => {
    const h = await setup();
    const change = await endedChange(h);
    const replaceEnded = h.sessions.replaceEnded.bind(h.sessions);
    h.sessions.replaceEnded = async (id) => {
      const answer = await replaceEnded(id);
      must(await h.service.abandon(id, "user"));
      return answer;
    };
    await h.service.continueMainSessions();
    expect(await rowsOf(h, change.id, "session-replaced")).toEqual([]);
    expect(warnings(h)).toEqual([
      {
        level: "warn",
        msg: "session replacement not recorded",
        fields: { changeId: change.id, code: "change-closed" },
      },
    ]);
  });

  test("a failed listing is logged and does not reject", async () => {
    const h = await setup();
    await endedChange(h);
    await h.store.dispose();
    await h.service.continueMainSessions();
    const [line, ...rest] = warnings(h);
    expect(rest).toEqual([]);
    expect(present(line, "a log line").msg).toBe("started changes not listed");
    current = undefined;
  });
});
