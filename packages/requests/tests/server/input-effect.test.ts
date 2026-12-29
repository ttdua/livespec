import { afterEach, beforeEach, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { PlannedInput } from "../../src/domain/decision.ts";
import type { Request } from "../../src/domain/request.ts";
import type { RequestsServiceDeps } from "../../src/server/deps.ts";
import { INPUT_EFFECT, inputEffect, requestEffectHandlers } from "../../src/server/input-effect.ts";
import { sqliteRequestRepositories } from "../../src/store/index.ts";
import {
  C1,
  P1,
  S1,
  must,
  present,
  question,
  raiseStuckStored,
  setupRequests,
  shapingReview,
  type Harness,
} from "./test-support.ts";

let h: Harness;
let asked: Request;
beforeEach(async () => {
  h = await setupRequests();
  asked = must(await h.service.open(question()));
});
afterEach(() => h.dispose());

const answerInput = { class: "answer", key: "k", text: "secret notes" } as const;

const runPayload = (payload: unknown, deps: RequestsServiceDeps = h.deps) =>
  requestEffectHandlers(deps)[INPUT_EFFECT]({
    id: 1,
    kind: INPUT_EFFECT,
    idempotencyKey: "k",
    payload,
  });

const run = (request: Request, input: PlannedInput = answerInput, deps?: RequestsServiceDeps) =>
  runPayload(JSON.parse(JSON.stringify(inputEffect(request, input).payload)), deps);

/** A stored request raised by the application, so it has no asker. */
async function raised(): Promise<Request> {
  const id = await raiseStuckStored(h, {
    projectId: P1,
    changeId: C1,
    changeVersion: 1,
    origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
    iterations: 3,
    reason: "cap",
  });
  return present(await h.repo().get(id), "request");
}

/** A stored Shaping review, so it has no asker. */
const review = async (): Promise<Request> => must(await h.service.open(shapingReview()));

test("the input goes to the asker with its trigger", async () => {
  const trigger = { kind: "gate", id: "request:x:round:1" } as const;
  await run(asked, { ...answerInput, trigger });
  expect(h.inputs.inputs).toEqual([
    { projectId: P1, sessionId: S1, class: "answer", key: "k", text: "secret notes", trigger },
  ]);
});

test("Answer reaches the successor", async () => {
  const successor = idOf("session", "s2");
  h.askers.replace(S1, successor);
  await run(asked);
  expect(h.inputs.inputs.map((i) => i.sessionId)).toEqual([successor]);
});

test("without an asker the change's main session receives the input", async () => {
  h.mainSessions.set(C1, idOf("session", "s-9"));
  await run(await raised());
  expect(h.inputs.inputs.map((i) => i.sessionId)).toEqual([idOf("session", "s-9")]);
});

test("without an asker the Shaping's session receives the input", async () => {
  h.mainSessions.setShaping(idOf("shaping", "s-1"), idOf("session", "sh-1"));
  await run(await review());
  expect(h.inputs.inputs.map((i) => i.sessionId)).toEqual([idOf("session", "sh-1")]);
});

test("a Shaping review without a session ends the effect", async () => {
  const request = await review();
  await run(request);
  expect(h.inputs.inputs).toEqual([]);
  expect(h.logger.logs.map((l) => l.fields)).toEqual([
    { requestId: request.id, projectId: P1, code: "no-session" },
  ]);
});

test("Repeated effect adds no second Input", async () => {
  await run(asked);
  await run(asked);
  expect(h.inputs.inputs).toHaveLength(1);
});

test("Missing session ends the effect", async () => {
  const noSession = await raised();
  await run(noSession);
  h.inputs.failNext("session-not-found");
  await run(asked);
  expect(h.inputs.inputs).toEqual([]);
  expect(h.logger.logs).toEqual([
    {
      level: "warn",
      msg: "request input skipped",
      fields: { requestId: noSession.id, projectId: P1, code: "no-session" },
    },
    {
      level: "warn",
      msg: "request input skipped",
      fields: { requestId: asked.id, projectId: P1, sessionId: S1, code: "session-not-found" },
    },
  ]);
});

test("Removed request ends the effect", async () => {
  const gone = idOf("request", "gone");
  await run({ ...asked, id: gone });
  expect(h.inputs.inputs).toEqual([]);
  expect(h.logger.logs).toEqual([
    {
      level: "warn",
      msg: "request input skipped",
      fields: { requestId: gone, code: "request-not-found" },
    },
  ]);
});

const boom = async (): Promise<never> => {
  throw new Error("boom secret");
};

test.each([
  {
    source: "the inputs port",
    code: "enqueue-failed",
    request: async () => asked,
    deps: () => ({ ...h.deps, inputs: { enqueue: boom } }),
  },
  {
    source: "the asker lookup",
    code: "holder-failed",
    request: async () => asked,
    deps: () => ({ ...h.deps, askers: { holderOf: boom } }),
  },
  {
    source: "the main session lookup",
    code: "of-failed",
    request: raised,
    deps: () => ({ ...h.deps, mainSessions: { of: boom, ofShaping: boom } }),
  },
  {
    source: "the Shaping session lookup",
    code: "of-failed",
    request: review,
    deps: () => ({ ...h.deps, mainSessions: { of: boom, ofShaping: boom } }),
  },
  {
    source: "the request read",
    code: "read-failed",
    request: async () => asked,
    deps: (): RequestsServiceDeps => ({
      ...h.deps,
      repos: (db) => ({ ...sqliteRequestRepositories(db), get: boom }),
    }),
  },
])("Failure text stays out of the outbox: $source", async ({ code, request, deps }) => {
  const error = await run(await request(), answerInput, deps()).then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(Error);
  const failure = error as Error;
  expect(failure.message).toContain(code);
  expect(failure.message).not.toContain("secret");
  expect(failure.cause).toBeUndefined();
});

test("a malformed payload fails the effect", async () => {
  await expect(runPayload({ requestId: asked.id })).rejects.toThrow("malformed-payload");
});
