import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { DISPATCHER, SCOUT, SHAPING, TASK, findingItem } from "../testing/builders.ts";
import { must, setupScouts, type Harness } from "./test-support.ts";

let h: Harness;
afterEach(() => h.dispose());

const kinds = async () => (await h.effects()).map((e) => e.idempotency_key);

describe("open", () => {
  test("Survey opened for a Shaping scout", async () => {
    h = await setupScouts();
    const survey = must(await h.openSurvey());
    expect(survey).toMatchObject({ id: SCOUT, version: 1, dispatcher: DISPATCHER, findings: [] });
    expect(survey.state).toEqual({ kind: "open" });
    expect(survey.subject).toEqual({ kind: "shaping", shapingId: SHAPING });
    const events = h.published();
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toEqual({ surveyId: SCOUT, version: 1 });
  });

  test("Opening is idempotent by task", async () => {
    h = await setupScouts();
    const first = must(await h.openSurvey());
    const second = must(await h.openSurvey({ dispatcher: idOf("session", "s-2") }));
    expect(second).toEqual(first);
    expect(second.dispatcher).toBe(DISPATCHER);
    expect(h.published()).toHaveLength(1);
  });

  test("a store failure answers store-failed", async () => {
    h = await setupScouts();
    await h.store.db.schema.dropTable("scout_survey").execute();
    const r = await h.openSurvey();
    expect(r).toMatchObject({ ok: false, error: { code: "store-failed" } });
  });
});

describe("recordFindings", () => {
  test("Mixed batch stores the valid item and bumps the version once", async () => {
    h = await setupScouts();
    await h.openSurvey();
    const out = must(
      await h.service.recordFindings(TASK, [findingItem(), findingItem({ text: " " })]),
    );
    expect(out.recorded).toEqual([0]);
    expect(out.rejected.map((r) => [r.index, r.issues.map((i) => i.path)])).toEqual([
      [1, ["text"]],
    ]);
    const stored = await h.service.byTask(TASK);
    expect(stored?.findings).toHaveLength(1);
    expect(stored?.version).toBe(2);
    expect(h.published().map((e) => e.payload)).toEqual([
      { surveyId: SCOUT, version: 1 },
      { surveyId: SCOUT, version: 2 },
    ]);
  });

  test("an all-rejected batch changes nothing", async () => {
    h = await setupScouts();
    await h.openSurvey();
    must(await h.service.recordFindings(TASK, [findingItem({ text: "" })]));
    expect((await h.service.byTask(TASK))?.version).toBe(1);
    expect(h.published()).toHaveLength(1);
  });

  test("Findings after submission are refused", async () => {
    h = await setupScouts();
    await h.openSurvey();
    must(await h.service.submit(TASK, { summary: "s", openPoints: [] }));
    const r = await h.service.recordFindings(TASK, [findingItem()]);
    expect(r).toMatchObject({ ok: false, error: { code: "survey-closed" } });
    const stored = await h.service.byTask(TASK);
    expect(stored?.findings).toEqual([]);
    expect(stored?.version).toBe(2);
  });

  test("an unknown task is survey-not-found", async () => {
    h = await setupScouts();
    const r = await h.service.recordFindings("nope", [findingItem()]);
    expect(r).toMatchObject({ ok: false, error: { code: "survey-not-found" } });
  });
});

describe("submit", () => {
  test("Submit closes the survey and enqueues both effects", async () => {
    h = await setupScouts();
    await h.openSurvey();
    must(await h.service.recordFindings(TASK, [findingItem(), findingItem({ text: "b" })]));
    const done = must(
      await h.service.submit(TASK, {
        summary: "rateLimit has three callers",
        openPoints: ["why?"],
      }),
    );
    expect(done.state).toMatchObject({
      kind: "submitted",
      result: { summary: "rateLimit has three callers", openPoints: ["why?"] },
    });
    expect(done.findings).toHaveLength(2);
    expect(await kinds()).toEqual(["scout-result:s-9", "scout-close:s-9"]);
  });

  test("Second submit is refused and keeps the first result", async () => {
    h = await setupScouts();
    await h.openSurvey();
    must(await h.service.submit(TASK, { summary: "first", openPoints: [] }));
    const again = await h.service.submit(TASK, { summary: "second", openPoints: [] });
    expect(again).toMatchObject({ ok: false, error: { code: "survey-closed" } });
    expect((await h.service.byTask(TASK))?.state).toMatchObject({ result: { summary: "first" } });
    expect(await h.effects()).toHaveLength(2);
  });

  test("Blank summary is invalid-result and the survey stays open", async () => {
    h = await setupScouts();
    await h.openSurvey();
    const r = await h.service.submit(TASK, { summary: "   ", openPoints: [] });
    if (r.ok) throw new Error("expected refusal");
    expect(r.error.code).toBe("invalid-result");
    expect(r.error.message).toContain("summary");
    expect((await h.service.byTask(TASK))?.state.kind).toBe("open");
    expect(await h.effects()).toEqual([]);
  });

  test("Two parallel submits give one transition and one delivery effect", async () => {
    h = await setupScouts();
    await h.openSurvey();
    const results = await Promise.all([
      h.service.submit(TASK, { summary: "a", openPoints: [] }),
      h.service.submit(TASK, { summary: "b", openPoints: [] }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toHaveLength(1);
    expect(await kinds()).toEqual(["scout-result:s-9", "scout-close:s-9"]);
    expect((await h.service.byTask(TASK))?.version).toBe(2);
  });
});

describe("terminal states", () => {
  test("a submitted survey stays submitted when abandoned; an abandoned one refuses submit", async () => {
    h = await setupScouts();
    await h.openSurvey();
    must(await h.service.submit(TASK, { summary: "s", openPoints: [] }));
    h.sessions.set(TASK, [{ id: SCOUT, state: "closed" }]);
    await h.service.reconcile(TASK);
    expect((await h.service.byTask(TASK))?.state.kind).toBe("submitted");

    await h.openSurvey({ id: idOf("session", "s-2"), taskId: "t2" });
    h.sessions.set("t2", [{ id: idOf("session", "s-2"), state: "failed" }]);
    await h.service.reconcile("t2");
    const r = await h.service.submit("t2", { summary: "late", openPoints: [] });
    expect(r).toMatchObject({ ok: false, error: { code: "survey-closed" } });
    expect((await h.service.byTask("t2"))?.state.kind).toBe("abandoned");
  });
});

describe("reconcile", () => {
  test("Scout ended without a successor", async () => {
    h = await setupScouts();
    await h.openSurvey();
    must(await h.service.recordFindings(TASK, [findingItem()]));
    h.sessions.set(TASK, [{ id: SCOUT, state: "failed" }]);
    await h.service.reconcile(TASK);
    const s = await h.service.byTask(TASK);
    expect(s?.state.kind).toBe("abandoned");
    expect(s?.findings).toHaveLength(1);
    expect(await kinds()).toEqual(["scout-result:s-9"]);
    expect(h.published().at(-1)?.payload).toEqual({ surveyId: SCOUT, version: 3 });
  });

  test("Successor keeps the survey open", async () => {
    h = await setupScouts();
    await h.openSurvey();
    h.sessions.set(TASK, [
      { id: SCOUT, state: "failed" },
      { id: idOf("session", "s-10"), state: "pending" },
    ]);
    await h.service.reconcile(TASK);
    expect((await h.service.byTask(TASK))?.state.kind).toBe("open");
    expect(await h.effects()).toEqual([]);
  });

  test("Unknown task changes nothing", async () => {
    h = await setupScouts();
    await h.service.reconcile("nope");
    expect(await h.effects()).toEqual([]);
  });

  test("Submitted survey is not abandoned and enqueues no second delivery", async () => {
    h = await setupScouts();
    await h.openSurvey();
    must(await h.service.submit(TASK, { summary: "s", openPoints: [] }));
    h.sessions.set(TASK, [{ id: SCOUT, state: "closed" }]);
    await h.service.reconcile(TASK);
    expect((await h.service.byTask(TASK))?.state.kind).toBe("submitted");
    expect(await h.effects()).toHaveLength(2);
  });

  test("a live session at the time of the read keeps the survey open", async () => {
    h = await setupScouts();
    await h.openSurvey();
    h.sessions.set(TASK, [{ id: SCOUT, state: "running" }]);
    await h.service.reconcile(TASK);
    expect((await h.service.byTask(TASK))?.state.kind).toBe("open");
  });

  test("reconcileOpen continues past one failing survey", async () => {
    h = await setupScouts();
    await h.openSurvey();
    const other = idOf("session", "s-2");
    await h.openSurvey({ id: other, taskId: "t2" });
    h.sessions.failing.add(TASK);
    h.sessions.set("t2", [{ id: other, state: "exited" }]);
    await h.service.reconcileOpen();
    expect((await h.service.byTask(TASK))?.state.kind).toBe("open");
    expect((await h.service.byTask("t2"))?.state.kind).toBe("abandoned");
    const warn = h.logger.logs.find((l) => l.level === "warn" || l.level === "error");
    expect(warn?.fields).toMatchObject({ surveyId: SCOUT });
  });
});

describe("reads", () => {
  test("byId and listBySubject", async () => {
    h = await setupScouts();
    await h.openSurvey();
    await h.openSurvey({ id: idOf("session", "s-2"), taskId: "t2" });
    await h.openSurvey({
      id: idOf("session", "s-3"),
      taskId: "t3",
      subject: { kind: "shaping", shapingId: idOf("shaping", "sh-2") },
    });
    expect((await h.service.byId(SCOUT))?.taskId).toBe(TASK);
    const listed = await h.service.listBySubject({ kind: "shaping", shapingId: SHAPING });
    expect(listed.map((s) => s.id)).toEqual([SCOUT, idOf("session", "s-2")]);
  });
});
