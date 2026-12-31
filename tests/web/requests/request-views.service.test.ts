import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type RequestId } from "@livespec/contracts";
import { createUserAnswers } from "@livespec/requests/user";
import {
  C1,
  codeOf,
  doc,
  gate,
  must,
  present,
  question,
  setupRequests,
  openedReview,
  type Harness,
} from "../../../packages/requests/tests/server/test-support.ts";
import { digestOf } from "../../../apps/web/src/lib/server/digest.ts";
import { requestVersion } from "../../../apps/web/src/lib/features/requests/domain.ts";
import { createRequestViews } from "../../../apps/web/src/lib/features/requests/server/request-views.service.ts";
import type { AnswerFormData } from "../../../apps/web/src/lib/features/requests/schemas/answer.schema.ts";

let h: Harness;
let views: ReturnType<typeof createRequestViews>;

beforeEach(async () => {
  h = await setupRequests();
  views = createRequestViews({ requests: h.service, answers: createUserAnswers(h.deps) });
});
afterEach(async () => {
  await h.dispose();
});

const unknown = idOf("request", "nope");
const open = async (raw: unknown): Promise<RequestId> => must(await h.service.open(raw)).id;
const stored = async (id: RequestId) => present(await h.repo().get(id), "request");

async function formData(
  id: RequestId,
  choice: string,
  over: Partial<AnswerFormData> = {},
): Promise<AnswerFormData> {
  const view = present(await views.view(id), "view");
  return {
    id,
    choice,
    ownAnswer: "",
    notes: "",
    proposal: "",
    contentVersion: view.contentVersion,
    ...over,
  };
}

const comments = [{ target: "spec", text: "too wide" }];

describe("request views reads", () => {
  test("the view takes one resolveMany call", async () => {
    const id = await open(question());
    const before = h.evidence.calls.length;

    const view = await views.view(id);

    expect(h.evidence.calls.length - before).toBe(1);
    expect(view?.ask).toBe("Which address?");
  });

  test("the item is the ask with the live version and no body", async () => {
    const id = await open(question());
    const version = requestVersion(must(await h.service.get(id)), digestOf);

    expect(await views.item(id)).toEqual({
      ref: { kind: "request", id },
      title: "Which address?",
      version,
      itemVersion: 1,
      related: {},
      body: null,
    });
    expect(await views.version(id)).toBe(version);
  });

  test("an unknown id has no view, item, version or discussion", async () => {
    expect(await views.view(unknown)).toBeUndefined();
    expect(await views.item(unknown)).toBeNull();
    expect(await views.version(unknown)).toBeNull();
    expect(await views.discussion(unknown)).toBeUndefined();
  });
});

describe("answering", () => {
  test("an option answers with notes and comments and returns the project", async () => {
    const id = await open(question());

    const res = await views.answer(await formData(id, "option:a", { notes: "n", comments }));

    expect(must(res)).toEqual({ projectId: (await stored(id)).projectId });
    expect((await views.view(id))?.answer).toMatchObject({
      kind: "closed",
      outcome: { kind: "answered", text: "Socket", notes: "n" },
    });
    expect((await stored(id)).state).toMatchObject({
      stage: "answered",
      answer: { optionId: "a", notes: "n", comments },
    });
  });

  test("an own answer carries its text", async () => {
    const id = await open(question({}, { allowOwnAnswer: true }));

    must(await views.answer(await formData(id, "own", { ownAnswer: "Use both" })));

    expect((await views.view(id))?.answer).toMatchObject({ outcome: { text: "Use both" } });
    expect((await stored(id)).state).toMatchObject({ answer: { ownAnswer: "Use both" } });
  });

  test("changes requests changes with notes and comments", async () => {
    const id = await open(gate("define-gate"));

    must(await views.answer(await formData(id, "changes", { notes: "Split it", comments })));

    expect((await views.view(id))?.answer).toEqual({
      kind: "awaiting",
      notes: "Split it",
      comments,
    });
    expect(await h.repo().rounds(id)).toMatchObject([
      { outcome: "changes-requested", notes: "Split it", comments },
    ]);
  });

  test("Content changed at submit", async () => {
    const id = await open(question());
    const data = await formData(id, "option:a");
    h.evidence.set(doc(), "changed", 2);

    expect(codeOf(await views.answer(data))).toBe("stale");
    expect((await stored(id)).state.stage).toBe("open");
  });

  test("Content changed at submit of a changes request", async () => {
    const id = await open(gate("define-gate"));
    const data = await formData(id, "changes", { notes: "Split it" });
    h.evidence.set(doc(), "changed", 2);

    expect(codeOf(await views.answer(data))).toBe("stale");
    expect((await stored(id)).state).toEqual({ stage: "open", awaitingRevision: false });
  });

  test("Chosen option removed before the submit", async () => {
    const id = await open(question());
    const data = await formData(id, "option:a");
    must(
      await h.service.revise(
        id,
        {
          ...question().content,
          options: [{ id: "b", label: "Port", consequence: "uses port" }],
        },
        { sessionId: idOf("session", "s1") },
      ),
    );

    expect(codeOf(await views.answer(data))).toBe("unknown-option");
    expect((await stored(id)).state.stage).toBe("open");
  });

  test("Open findings refuse a gate", async () => {
    const id = await open(gate("define-gate"));
    const data = await formData(id, "option:approve");
    h.findings.set({ changeId: C1, phaseId: "define", iteration: 1, review: "spec" }, [
      { id: "f1", title: "finding f1", severity: "minor", open: true },
    ]);

    expect(codeOf(await views.answer(data))).toBe("open-findings");
    expect((await stored(id)).state.stage).toBe("open");
  });

  test("Refused Shaping review", async () => {
    const { id } = await openedReview(h);
    const data = await formData(id, "option:approve");
    h.reviewedShapings.refuse("brief-invalid", "The brief names no change");

    expect(await views.answer(data)).toMatchObject({
      ok: false,
      error: { code: "shaping-refused", message: "The brief names no change" },
    });
    expect((await stored(id)).state.stage).toBe("open");
  });

  test.each(["", "a", "option:"])("the choice %p is invalid-answer", async (choice) => {
    const id = await open(question());

    expect(codeOf(await views.answer(await formData(id, choice)))).toBe("invalid-answer");
    expect((await stored(id)).state.stage).toBe("open");
  });

  test("a stored answer or message is not read again", async () => {
    const id = await open(question());
    const data = await formData(id, "option:a");
    const unreadable = createRequestViews({
      requests: { get: () => Promise.reject(new Error("read after the commit")) },
      answers: createUserAnswers(h.deps),
    });

    must(await unreadable.discuss({ id, text: "why?" }));
    must(await unreadable.answer(data));
    expect((await stored(id)).state.stage).toBe("answered");
  });

  test("an unknown id is request-not-found", async () => {
    const data = {
      id: unknown,
      choice: "option:a",
      ownAnswer: "",
      notes: "",
      proposal: "",
      contentVersion: "v",
    };

    expect(codeOf(await views.answer(data))).toBe("request-not-found");
    expect(codeOf(await views.answer({ ...data, choice: "" }))).toBe("request-not-found");
    expect(codeOf(await views.discuss({ id: unknown, text: "hi" }))).toBe("request-not-found");
  });
});

describe("what a view adds", () => {
  const proposal = [{ base: "rate-limit", name: "rate-limit", priority: "normal", dependsOn: [] }];

  const spied = () => {
    const answers = createUserAnswers(h.deps);
    const calls: unknown[] = [];
    const service = createRequestViews({
      requests: h.service,
      answers: {
        ...answers,
        answer: (id, input) => {
          calls.push(input);
          return answers.answer(id, input);
        },
        requestChanges: (id, input) => {
          calls.push(input);
          return answers.requestChanges(id, input);
        },
      },
    });
    return { service, calls };
  };

  test("the proposal of an approval arrives parsed", async () => {
    const { id } = await openedReview(h);
    const { service, calls } = spied();
    const data = await formData(id, "option:approve", { proposal: JSON.stringify(proposal) });

    must(await service.answer(data));

    expect(calls).toMatchObject([{ optionId: "approve", proposal }]);
  });

  test("a proposal that is no JSON is invalid-answer", async () => {
    const { id } = await openedReview(h);
    const { service, calls } = spied();

    const res = await service.answer(await formData(id, "option:approve", { proposal: "[" }));

    expect(res).toMatchObject({
      ok: false,
      error: { code: "invalid-answer", details: { reason: "proposal" } },
    });
    expect(calls).toEqual([]);
    expect((await stored(id)).state.stage).toBe("open");
  });

  test("a proposal for another kind is refused as the proposal", async () => {
    const id = await open(question());

    const res = await views.answer(await formData(id, "option:a", { proposal: "[]" }));

    expect(res).toMatchObject({
      ok: false,
      error: { code: "invalid-answer", details: { reason: "proposal" } },
    });
  });

  test("Request changes sends the comments and no proposal", async () => {
    const id = await open(gate("define-gate"));
    const { service, calls } = spied();
    const labelled = [{ target: "scenario/s/Burst", label: "Burst", text: "Name the limit" }];
    const data = await formData(id, "changes", {
      notes: "Be precise",
      comments: labelled,
      proposal: "[]",
    });

    must(await service.answer(data));

    expect(calls).toStrictEqual([
      { notes: "Be precise", comments: labelled, contentVersion: data.contentVersion },
    ]);
  });
});

describe("discussion", () => {
  test("discuss stores the message", async () => {
    const id = await open(question());

    expect(must(await views.discuss({ id, text: "why the socket?" }))).toBeUndefined();

    expect(await views.discussion(id)).toMatchObject({
      version: "1",
      messages: [{ author: "you", text: "why the socket?" }],
    });
  });
});
