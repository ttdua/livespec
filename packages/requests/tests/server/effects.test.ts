import { afterEach, beforeEach, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { Request } from "../../src/domain/request.ts";
import { runEffects } from "../../src/server/effects.ts";
import { C1, P1, S1, must, question, setupRequests, type Harness } from "./test-support.ts";

let h: Harness;
let asked: Request;
beforeEach(async () => {
  h = await setupRequests();
  asked = must(await h.service.open(question()));
});
afterEach(() => h.dispose());

const answerInput = { class: "answer", key: "k", text: "secret notes" } as const;
const noAsker = (r: Request): Request => {
  const { asker: _asker, ...rest } = r;
  return rest;
};

test("inputs go to the asker and the draft is cleared", async () => {
  await runEffects(h.deps, {
    outcome: { request: asked, inputs: [answerInput], clearDraft: true },
  });
  expect(h.inputs.inputs).toEqual([
    { projectId: P1, sessionId: S1, class: "answer", key: "k", text: "secret notes" },
  ]);
  expect(h.drafts.cleared).toEqual([`request:${asked.id}`]);
});

test("a message input key gets the stored seq", async () => {
  const message = { seq: 3, author: "user", text: "why?", at: new Date(0) } as const;
  const input = { class: "instruction", key: `request:${asked.id}:msg`, text: "why?" } as const;
  await runEffects(h.deps, {
    outcome: { request: asked, inputs: [input], clearDraft: false },
    message,
  });
  expect(h.inputs.inputs.map((i) => i.key)).toEqual([`request:${asked.id}:msg:3`]);
  expect(h.drafts.cleared).toEqual([]);
});

test("a planned trigger reaches the input port", async () => {
  const trigger = { kind: "gate", id: "request:x:round:1" } as const;
  await runEffects(h.deps, {
    outcome: { request: asked, inputs: [{ ...answerInput, trigger }], clearDraft: false },
  });
  expect(h.inputs.inputs[0]?.trigger).toEqual(trigger);
});

test("without an asker the change's main session receives the input", async () => {
  h.mainSessions.set(C1, idOf("session", "s-9"));
  await runEffects(h.deps, {
    outcome: { request: noAsker(asked), inputs: [answerInput], clearDraft: false },
  });
  expect(h.inputs.inputs.map((i) => i.sessionId)).toEqual([idOf("session", "s-9")]);
});

test("without any session the input is skipped with an id-only warning", async () => {
  await runEffects(h.deps, {
    outcome: { request: noAsker(asked), inputs: [answerInput], clearDraft: true },
  });
  expect(h.inputs.inputs).toEqual([]);
  expect(h.drafts.cleared).toEqual([`request:${asked.id}`]);
  expect(h.logger.logs).toEqual([
    {
      level: "warn",
      msg: "request input skipped: no session",
      fields: { requestId: asked.id, projectId: P1 },
    },
  ]);
});

test("a rejected input is logged by code only", async () => {
  h.inputs.failNext();
  await runEffects(h.deps, {
    outcome: { request: asked, inputs: [answerInput], clearDraft: false },
  });
  expect(h.logger.logs).toEqual([
    {
      level: "warn",
      msg: "request input not queued",
      fields: { requestId: asked.id, projectId: P1, sessionId: S1, code: "invalid-input" },
    },
  ]);
  expect(JSON.stringify(h.logger.logs)).not.toContain("secret");
});

test("a throwing session lookup is logged by code and never throws", async () => {
  Object.assign(h.mainSessions, {
    of: async () => {
      throw new Error("boom secret");
    },
  });
  await runEffects(h.deps, {
    outcome: { request: noAsker(asked), inputs: [answerInput], clearDraft: true },
  });
  expect(h.drafts.cleared).toEqual([`request:${asked.id}`]);
  expect(h.logger.logs.map((l) => l.fields?.code)).toEqual(["of-failed"]);
  expect(JSON.stringify(h.logger.logs)).not.toContain("secret");
});

test("a throwing enqueue is logged by code and never throws", async () => {
  Object.assign(h.inputs, {
    enqueue: async () => {
      throw new Error("boom secret");
    },
  });
  await runEffects(h.deps, {
    outcome: { request: asked, inputs: [answerInput], clearDraft: true },
  });
  expect(h.drafts.cleared).toEqual([`request:${asked.id}`]);
  expect(h.logger.logs.map((l) => l.fields?.code)).toEqual(["enqueue-failed"]);
  expect(JSON.stringify(h.logger.logs)).not.toContain("secret");
});
