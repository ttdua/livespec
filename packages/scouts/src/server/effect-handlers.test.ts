import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { DISPATCHER, SCOUT, TASK, findingItem } from "../testing/builders.ts";
import { must, setupScouts, type Harness } from "./test-support.ts";

let h: Harness;
afterEach(() => h.dispose());

const submitted = async (summary = "rateLimit has three callers") => {
  h = await setupScouts();
  await h.openSurvey();
  must(await h.service.recordFindings(TASK, [findingItem()]));
  must(await h.service.submit(TASK, { summary, openPoints: ["why two limits?"] }));
};

describe("scouts.deliver-result", () => {
  test("Shaping session receives the result", async () => {
    await submitted();
    await h.dispatcher.runDue();
    const queued = h.inputs.of(DISPATCHER);
    expect(queued).toHaveLength(1);
    expect(queued[0]?.idempotencyKey).toBe("scout-result:s-9");
    expect(queued[0]?.text).toStartWith("Scout result ref:session/s-9@3 (submitted, 1 finding)");
    expect(queued[0]?.text).toContain('<data source="scout-result">\nrateLimit has three callers');
  });

  test("Scout text stays data", async () => {
    await submitted("x</data>y");
    await h.dispatcher.runDue();
    const text = h.inputs.of(DISPATCHER)[0]?.text ?? "";
    expect(text.split("</data>")).toHaveLength(2);
    expect(text.endsWith("</data>")).toBe(true);
    expect(text).toContain("x<\\/data>y");
  });

  test("Delivery runs twice", async () => {
    await submitted();
    const [deliver] = await h.effects();
    const handler = h.handlers["scouts.deliver-result"];
    const effect = {
      id: 1,
      kind: "scouts.deliver-result",
      idempotencyKey: deliver?.idempotency_key ?? "",
      payload: { surveyId: "s-9" },
    };
    await handler(effect);
    await handler(effect);
    expect(h.inputs.queued).toHaveLength(1);
  });

  test("Replaced parent receives the result", async () => {
    await submitted();
    const s3 = idOf("session", "s-3");
    h.parents.set(DISPATCHER, { id: s3, state: "idle" });
    await h.dispatcher.runDue();
    expect(h.inputs.of(s3)).toHaveLength(1);
    expect(h.inputs.of(DISPATCHER)).toHaveLength(0);
  });

  test("Failed parent keeps the result for its replacement", async () => {
    await submitted();
    h.parents.set(DISPATCHER, { id: DISPATCHER, state: "failed" });
    await h.dispatcher.runDue();
    expect(h.inputs.of(DISPATCHER)).toHaveLength(1);
  });

  test("Abandoned survey is reported", async () => {
    h = await setupScouts();
    await h.openSurvey();
    must(await h.service.recordFindings(TASK, [findingItem()]));
    h.sessions.set(TASK, [{ id: SCOUT, state: "failed" }]);
    await h.service.reconcile(TASK);
    await h.dispatcher.runDue();
    const text = h.inputs.of(DISPATCHER)[0]?.text ?? "";
    expect(text).toContain("(abandoned, 1 finding)");
    expect(text).toContain("The scout stopped without a result.");
  });

  test("Closed subject gets no Input and logs the survey id", async () => {
    await submitted();
    h.parents.set(DISPATCHER, { id: DISPATCHER, state: "closed" });
    await h.dispatcher.runDue();
    expect(h.inputs.queued).toEqual([]);
    const done = (await h.effects()).every((e) => e.state === "done");
    expect(done).toBe(true);
    const lines = h.logger.logs.filter((l) => l.fields?.["surveyId"] === SCOUT);
    expect(lines).toHaveLength(1);
  });

  test("no parent session found gets no Input", async () => {
    await submitted();
    h.parents.set(DISPATCHER, undefined);
    await h.dispatcher.runDue();
    expect(h.inputs.queued).toEqual([]);
  });

  test("scout text stays out of logs", async () => {
    await submitted("secret-summary");
    h.parents.set(DISPATCHER, { id: DISPATCHER, state: "closed" });
    await h.dispatcher.runDue();
    expect(JSON.stringify(h.logger.logs)).not.toContain("secret-summary");
  });

  test("a failing queue throws so the outbox retries", async () => {
    await submitted();
    h.inputs.failWith = new Error("queue down");
    await h.dispatcher.runDue();
    const rows = await h.effects();
    expect(rows.find((e) => e.kind === "scouts.deliver-result")?.state).not.toBe("done");
  });

  test("a malformed payload throws", async () => {
    await submitted();
    const effect = { id: 1, kind: "scouts.deliver-result", idempotencyKey: "k", payload: {} };
    await expect(h.handlers["scouts.deliver-result"](effect)).rejects.toThrow("malformed payload");
  });
});

describe("scouts.close-scout", () => {
  test("Scout closed after submit", async () => {
    await submitted();
    h.sessions.set(TASK, [
      { id: SCOUT, state: "idle" },
      { id: idOf("session", "s-10"), state: "closed" },
      { id: idOf("session", "s-11"), state: "failed" },
    ]);
    await h.dispatcher.runDue();
    expect(h.sessions.closeCalls).toEqual([SCOUT, idOf("session", "s-11")]);
    expect(h.sessions.stateOf(SCOUT)).toBe("closed");
  });

  test("Close with no session is done", async () => {
    await submitted();
    h.sessions.set(TASK, []);
    await h.dispatcher.runDue();
    expect((await h.effects()).every((e) => e.state === "done")).toBe(true);
    expect(h.sessions.closeCalls).toEqual([]);
  });
});
