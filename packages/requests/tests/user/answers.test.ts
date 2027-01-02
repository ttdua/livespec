import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { domainError, idOf, type RequestId } from "@livespec/contracts";
import {
  C1,
  P1,
  S1,
  codeOf,
  doc,
  gate,
  must,
  present,
  question,
  raiseStuckStored,
  setupRequests,
  type Harness,
} from "../server/test-support.ts";
import { createUserAnswers, type UserAnswers } from "../../src/user/answers.ts";
import { sqliteRequestRepositories } from "../../src/store/index.ts";
import { PLAN_EDIT_EFFECT } from "../fakes/ports.ts";

let h: Harness;
let user: UserAnswers;
beforeEach(async () => {
  h = await setupRequests();
  user = createUserAnswers(h.deps);
});
afterEach(() => h.dispose());

const versionOf = async (id: RequestId) => must(await h.service.get(id)).contentVersion;
const stored = async (id: RequestId) => present(await h.repo().get(id), "request");
const answered = () => h.eventTypes().filter((t) => t === "request.answered");
const posted = () => h.bus.published.filter((e) => e.type === "request.message-posted");

describe("answer", () => {
  test("moves the request, queues one answer input and clears the draft", async () => {
    const r = must(await h.service.open(question()));
    const done = must(
      await user.answer(r.id, { optionId: "a", contentVersion: await versionOf(r.id) }),
    );
    expect(done.state).toMatchObject({ stage: "answered", answer: { actor: "user" } });
    expect(await stored(r.id)).toEqual(done);
    expect(answered()).toHaveLength(1);
    await h.runInputs();
    expect(h.inputs.inputs).toEqual([
      {
        projectId: P1,
        sessionId: S1,
        class: "answer",
        key: `request:${r.id}:answer`,
        text: "Chose: Socket",
      },
    ]);
    expect(h.drafts.cleared).toEqual([`request:${r.id}`]);
  });

  test("Answering does not load", async () => {
    const issue = { kind: "issue", id: "12", version: 1 } as const;
    const r = must(await h.service.open(question({}, { evidence: [issue] })));
    const contentVersion = await versionOf(r.id);
    h.evidence.loads.length = 0;
    h.evidence.calls.length = 0;
    must(await user.answer(r.id, { optionId: "a", contentVersion }));
    expect(h.evidence.calls.flatMap((call) => call.refs)).toContainEqual(issue);
    expect(h.evidence.loads).toEqual([]);
  });

  test("answering again is request-closed", async () => {
    const r = must(await h.service.open(question()));
    const input = { optionId: "a", contentVersion: await versionOf(r.id) };
    must(await user.answer(r.id, input));
    expect(codeOf(await user.answer(r.id, input))).toBe("request-closed");
    expect(answered()).toHaveLength(1);
  });

  test("an unknown request is request-not-found", async () => {
    const res = await user.answer(idOf("request", "nope"), { optionId: "a", contentVersion: "x" });
    expect(codeOf(res)).toBe("request-not-found");
  });

  test("stale after the evidence version changed; the draft is kept", async () => {
    const r = must(await h.service.open(question()));
    const version = await versionOf(r.id);
    h.evidence.set(doc(), "changed", 4);
    expect(codeOf(await user.answer(r.id, { optionId: "a", contentVersion: version }))).toBe(
      "stale",
    );
    expect(h.drafts.cleared).toEqual([]);
    expect(await h.inputEffects()).toEqual([]);
    expect((await stored(r.id)).state.stage).toBe("open");
  });

  test("a revision makes the earlier version stale", async () => {
    const r = must(await h.service.open(question()));
    const version = await versionOf(r.id);
    must(await h.service.revise(r.id, { ...r.content, ask: "Which port?" }, { sessionId: S1 }));
    expect(codeOf(await user.answer(r.id, { optionId: "a", contentVersion: version }))).toBe(
      "stale",
    );
  });

  test("a change reference version bump is not stale", async () => {
    const changeRef = { kind: "change", id: C1, version: 1 } as const;
    const r = must(await h.service.open(question({}, { evidence: [doc(), changeRef] })));
    const version = await versionOf(r.id);
    h.evidence.set(changeRef, "changed", 9);
    expect((await user.answer(r.id, { optionId: "a", contentVersion: version })).ok).toBe(true);
  });

  test("a finding opened after the gate was raised is open-findings", async () => {
    const g = must(await h.service.open(gate("define-gate")));
    h.findings.set({ changeId: C1, phaseId: "define", iteration: 1, review: "spec" }, [
      { id: "f1", title: "t", severity: "major", open: true },
    ]);
    const res = await user.answer(g.id, {
      optionId: "approve",
      contentVersion: await versionOf(g.id),
    });
    expect(codeOf(res)).toBe("open-findings");
    expect(h.drafts.cleared).toEqual([]);
  });

  test("a gate with clear findings is approved", async () => {
    const g = must(await h.service.open(gate("define-gate")));
    const res = await user.answer(g.id, {
      optionId: "approve",
      contentVersion: await versionOf(g.id),
    });
    expect(res.ok).toBe(true);
    expect(await h.service.gateApproved(C1, "define", 1)).toBe(true);
  });

  test("approving a Define gate whose review did not run succeeds", async () => {
    h.findings.set({ changeId: C1, phaseId: "define", iteration: 1, review: "spec" }, [], false);
    const g = must(await h.service.open(gate("define-gate")));
    const res = await user.answer(g.id, {
      optionId: "approve",
      contentVersion: await versionOf(g.id),
    });
    expect(res.ok).toBe(true);
  });

  test("Comments of an approval reach the asker", async () => {
    const g = must(await h.service.open(gate("define-gate")));
    const comments = [{ target: "requirement/d-1", label: "Per-IP cap", text: "Name the limit" }];
    must(
      await user.answer(g.id, {
        optionId: "approve",
        notes: "Good",
        comments,
        contentVersion: await versionOf(g.id),
      }),
    );
    await h.runInputs();
    expect(h.inputs.inputs.map((i) => [i.sessionId, i.class, i.text])).toEqual([
      [S1, "answer", "Chose: Approve\nNotes: Good\nPer-IP cap (requirement/d-1): Name the limit"],
    ]);
  });

  test("a refused answer keeps the draft", async () => {
    const r = must(await h.service.open(question()));
    expect(codeOf(await user.answer(r.id, { optionId: "zzz", contentVersion: "x" }))).toBe(
      "unknown-option",
    );
    expect(h.drafts.cleared).toEqual([]);
  });

  test("Application-raised request reaches the main session", async () => {
    const id = await raiseStuckStored(h, {
      projectId: P1,
      changeId: C1,
      changeVersion: 1,
      origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
      iterations: 3,
      reason: "cap",
    });
    must(await user.answer(id, { optionId: "stop", contentVersion: await versionOf(id) }));
    h.mainSessions.set(C1, idOf("session", "s-9"));
    await h.runInputs();
    expect(h.inputs.inputs.map((i) => i.sessionId)).toEqual([idOf("session", "s-9")]);
    expect(h.inputs.inputs[0]?.trigger).toEqual({ kind: "answer", id: `request:${id}:answer` });
  });

  test("Failed enqueue keeps the answer", async () => {
    const g = must(await h.service.open(gate("ship-gate")));
    h.inputs.failNext();
    const res = await user.answer(g.id, {
      optionId: "approve",
      notes: "private note",
      contentVersion: await versionOf(g.id),
    });
    expect(res.ok).toBe(true);
    await h.runInputs();
    const [first] = await h.inputEffects();
    expect(first?.state).toBe("pending");
    expect(first?.last_error).toContain("invalid-input");
    expect(first?.last_error).not.toContain("private note");
    h.clock.advance(1000);
    await h.runInputs();
    expect(h.inputs.inputs).toHaveLength(1);
    expect((await h.inputEffects()).map((e) => e.state)).toEqual(["done"]);
  });

  test("Input is committed with the command", async () => {
    const first = must(await h.service.open(question()));
    const second = must(await h.service.open(question()));
    const third = must(await h.service.open(question()));
    must(await user.answer(first.id, { optionId: "a", contentVersion: await versionOf(first.id) }));
    must(
      await user.requestChanges(second.id, {
        notes: "rework",
        contentVersion: await versionOf(second.id),
      }),
    );
    const message = must(await user.discuss(third.id, "why?"));
    expect((await h.inputEffects()).map((e) => e.state)).toEqual(["pending", "pending", "pending"]);
    expect(h.inputs.inputs).toEqual([]);
    await h.runInputs();
    expect(h.inputs.inputs.map((i) => i.key)).toEqual([
      `request:${first.id}:answer`,
      `request:${second.id}:round:1`,
      `request:${third.id}:msg:${message.seq}`,
    ]);
  });

  test("Refused command stores no effect", async () => {
    const r = must(await h.service.open(question()));
    const version = await versionOf(r.id);
    h.evidence.set(doc(), "changed", 4);
    expect(codeOf(await user.answer(r.id, { optionId: "a", contentVersion: version }))).toBe(
      "stale",
    );
    expect(await h.inputEffects()).toEqual([]);
  });

  test("Each round of a gate is its own milestone", async () => {
    const g = must(await h.service.open(gate("ship-gate")));
    must(
      await user.requestChanges(g.id, { notes: "rework", contentVersion: await versionOf(g.id) }),
    );
    must(await h.service.revise(g.id, { ...g.content, ask: "Ship it now?" }, { sessionId: S1 }));
    must(await user.answer(g.id, { optionId: "approve", contentVersion: await versionOf(g.id) }));
    await h.runInputs();
    const triggers = h.inputs.inputs.filter((i) => i.class === "answer").map((i) => i.trigger);
    expect(triggers).toEqual([
      { kind: "gate", id: `request:${g.id}:round:1` },
      { kind: "gate", id: `request:${g.id}:round:2` },
    ]);
  });

  test("no session: the answer commits, no input, a warning with ids only", async () => {
    const id = await raiseStuckStored(h, {
      projectId: P1,
      changeId: C1,
      changeVersion: 1,
      origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
      iterations: 3,
      reason: "cap",
    });
    const res = await user.answer(id, {
      optionId: "stop",
      notes: "private note",
      contentVersion: await versionOf(id),
    });
    expect(res.ok).toBe(true);
    await h.runInputs();
    expect(h.inputs.inputs).toEqual([]);
    expect(h.logger.logs).toEqual([
      {
        level: "warn",
        msg: "request input skipped",
        fields: { requestId: id, projectId: P1, code: "no-session" },
      },
    ]);
  });

  test("a throwing input port does not undo the committed answer", async () => {
    const r = must(await h.service.open(question()));
    Object.assign(h.inputs, {
      enqueue: async () => {
        throw new Error("boom secret");
      },
    });
    const res = await user.answer(r.id, { optionId: "a", contentVersion: await versionOf(r.id) });
    expect(res.ok).toBe(true);
    expect(h.drafts.cleared).toEqual([`request:${r.id}`]);
    await h.runInputs();
    expect((await h.inputEffects()).map((e) => e.state)).toEqual(["pending"]);
    expect((await h.inputEffects())[0]?.last_error).not.toContain("secret");
    expect(JSON.stringify(h.logger.logs)).not.toContain("secret");
  });

  test("two concurrent answers: one ok, one request-closed, one event", async () => {
    const r = must(await h.service.open(question()));
    const input = { optionId: "a", contentVersion: await versionOf(r.id) };
    const results = await Promise.all([user.answer(r.id, input), user.answer(r.id, input)]);
    expect(results.filter((x) => x.ok)).toHaveLength(1);
    expect(results.map((x) => (x.ok ? "ok" : x.error.code)).toSorted()).toEqual([
      "ok",
      "request-closed",
    ]);
    expect(answered()).toHaveLength(1);
  });
});

describe("requestChanges", () => {
  test("closes the round, queues an input, clears the draft; approve then awaits revision", async () => {
    const r = must(await h.service.open(question()));
    const done = must(
      await user.requestChanges(r.id, { notes: "rework", contentVersion: await versionOf(r.id) }),
    );
    expect(done.state).toEqual({ stage: "open", awaitingRevision: true });
    expect((await h.repo().rounds(r.id)).map((x) => x.outcome)).toEqual(["changes-requested"]);
    await h.runInputs();
    expect(h.inputs.inputs).toHaveLength(1);
    expect(h.drafts.cleared).toEqual([`request:${r.id}`]);
    expect(h.eventTypes()).toContain("request.changes-requested");
    const again = await user.answer(r.id, { optionId: "a", contentVersion: await versionOf(r.id) });
    expect(codeOf(again)).toBe("awaiting-revision");
  });

  test("a stale content version is stale and keeps the draft", async () => {
    const r = must(await h.service.open(question()));
    const version = await versionOf(r.id);
    must(await h.service.revise(r.id, { ...r.content, ask: "Which port?" }, { sessionId: S1 }));
    const res = await user.requestChanges(r.id, { notes: "rework", contentVersion: version });
    expect(codeOf(res)).toBe("stale");
    expect(h.drafts.cleared).toEqual([]);
    expect(await h.inputEffects()).toEqual([]);
  });

  test("empty notes is invalid-answer and keeps the draft", async () => {
    const r = must(await h.service.open(question()));
    const res = await user.requestChanges(r.id, { notes: " ", contentVersion: "x" });
    expect(codeOf(res)).toBe("invalid-answer");
    expect(h.drafts.cleared).toEqual([]);
  });
});

describe("discuss", () => {
  test("an answered request is request-closed", async () => {
    const r = must(await h.service.open(question()));
    must(await user.answer(r.id, { optionId: "a", contentVersion: await versionOf(r.id) }));
    expect(codeOf(await user.discuss(r.id, "too late"))).toBe("request-closed");
  });

  test("stores the message and queues one instruction; the state is unchanged", async () => {
    const r = must(await h.service.open(question()));
    const m = must(await user.discuss(r.id, "why?"));
    expect(m).toMatchObject({ author: "user", text: "why?" });
    await h.runInputs();
    expect(h.inputs.inputs.map((i) => [i.class, i.key])).toEqual([
      ["instruction", `request:${r.id}:msg:${m.seq}`],
    ]);
    expect(await stored(r.id)).toEqual(r);
    expect(h.drafts.cleared).toEqual([]);
  });

  test("Discuss keeps the request open", async () => {
    const r = must(await h.service.open(question()));
    must(await user.discuss(r.id, "why not use the socket address?"));
    must(await h.service.reply(r.id, S1, "because"));
    await h.runInputs();
    expect(h.inputs.inputs).toHaveLength(1);
    expect(posted().map((e) => e.payload)).toEqual([
      { requestId: r.id, author: "user" },
      { requestId: r.id, author: "agent" },
    ]);
    expect(await stored(r.id)).toEqual(r);
  });

  test("Refused message publishes nothing", async () => {
    const r = must(await h.service.open(question()));
    must(await user.answer(r.id, { optionId: "a", contentVersion: await versionOf(r.id) }));
    expect(codeOf(await user.discuss(r.id, "too late"))).toBe("request-closed");
    expect(codeOf(await h.service.reply(r.id, S1, "too late"))).toBe("request-closed");
    expect(posted()).toEqual([]);
  });
});

const planEdits = async () => {
  const effects = await h.store.db
    .selectFrom("store_effects")
    .select("payload")
    .where("kind", "=", PLAN_EDIT_EFFECT)
    .execute();
  return effects.map((e): unknown => JSON.parse(e.payload));
};

describe("approval of a Plan gate", () => {
  const edits = [{ unit: "u-api", difficulty: "high" }];
  const openGate = async () => must(await h.service.open(gate("plan-gate")));
  const approval = async (id: RequestId) => ({
    optionId: "approve",
    notes: "Good",
    proposal: edits,
    contentVersion: await versionOf(id),
  });

  test("Approval with edits", async () => {
    const g = await openGate();
    h.plans.answer(C1, ["api: Difficulty: high"]);
    const done = must(await user.answer(g.id, await approval(g.id)));
    expect(done.state.stage).toBe("answered");
    expect(h.plans.calls).toEqual([
      { projectId: P1, changeId: C1, phaseId: "plan", iteration: 1, edits },
    ]);
    expect(await planEdits()).toEqual([{ edits, at: h.clock.now().getTime() }]);
    await h.runInputs();
    expect(h.inputs.inputs.map((i) => [i.sessionId, i.class, i.text])).toEqual([
      [S1, "answer", "Chose: Approve\napi: Difficulty: high\nNotes: Good"],
    ]);
  });

  test("Plan that cannot be built", async () => {
    const g = await openGate();
    const gap = domainError("plan-not-ready", "a scenario is not covered", { issues: ["gap"] });
    h.plans.refuse(C1, gap);
    const input = await approval(g.id);
    expect(await user.answer(g.id, input)).toMatchObject({
      ok: false,
      error: {
        code: "gate-conditions-unmet",
        message: "a scenario is not covered",
        details: { code: "plan-not-ready", details: { issues: ["gap"] } },
      },
    });
    expect((await stored(g.id)).state).toEqual({ stage: "open", awaitingRevision: false });
    expect(await planEdits()).toEqual([]);
    expect(await h.inputEffects()).toEqual([]);
    expect(h.drafts.cleared).toEqual([]);
    must(
      await user.requestChanges(g.id, {
        notes: "Cover it",
        contentVersion: input.contentVersion,
      }),
    );
  });

  test("Request changes does not ask", async () => {
    const g = await openGate();
    must(
      await user.requestChanges(g.id, {
        notes: "Split it",
        contentVersion: await versionOf(g.id),
      }),
    );
    expect(h.plans.calls).toEqual([]);
  });

  test("Edits roll back with the answer", async () => {
    let failing = false;
    await h.dispose();
    h = await setupRequests({
      repos: (db) => {
        const repo = sqliteRequestRepositories(db);
        return {
          ...repo,
          save: async (request, expected) => {
            if (failing) throw new Error("disk full");
            return repo.save(request, expected);
          },
        };
      },
    });
    user = createUserAnswers(h.deps);
    const g = await openGate();
    const input = await approval(g.id);
    failing = true;
    await expect(user.answer(g.id, input)).rejects.toThrow("disk full");
    expect(h.plans.calls).toHaveLength(1);
    expect(h.plans.applied).toHaveLength(1);
    expect(await planEdits()).toEqual([]);
    expect((await stored(g.id)).state).toEqual({ stage: "open", awaitingRevision: false });
    expect(await h.inputEffects()).toEqual([]);
  });
});

describe("conditions of a Define gate", () => {
  const invalidDocs = domainError("invalid-docs", "the docs are invalid", { issues: ["i1"] });

  test("Define gate whose spec became invalid", async () => {
    const r = must(await h.service.open(gate("define-gate")));
    h.conditions.refuse(C1, invalidDocs);
    const contentVersion = await versionOf(r.id);
    const refused = await user.answer(r.id, { optionId: "approve", contentVersion });
    expect(refused).toMatchObject({
      ok: false,
      error: {
        code: "gate-conditions-unmet",
        message: "the docs are invalid",
        details: { code: "invalid-docs", details: { issues: ["i1"] } },
      },
    });
    expect((await stored(r.id)).state).toEqual({ stage: "open", awaitingRevision: false });
    expect(h.conditions.calls).toEqual([{ projectId: P1, changeId: C1 }]);
    expect(h.drafts.cleared).toEqual([]);
    await h.runInputs();
    expect(h.inputs.inputs).toEqual([]);
    must(await user.requestChanges(r.id, { notes: "Fix the spec", contentVersion }));
  });

  test("Conditions of other requests", async () => {
    h.conditions.refuse(C1, invalidDocs);
    for (const [raw, optionId] of [
      [question(), "a"],
      [gate("plan-gate"), "approve"],
      [gate("ship-gate"), "approve"],
    ] as const) {
      const r = must(await h.service.open(raw));
      must(await user.answer(r.id, { optionId, contentVersion: await versionOf(r.id) }));
    }
    expect(h.conditions.calls).toEqual([]);
  });
});

describe("an answer is checked where it is stored", () => {
  const open = async (raw: unknown) => must(await h.service.open(raw));
  const approval = async (id: RequestId) => ({
    optionId: "approve",
    contentVersion: await versionOf(id),
  });

  async function expectStillOpen(id: RequestId): Promise<void> {
    expect(await stored(id)).toMatchObject({
      round: 1,
      state: { stage: "open", awaitingRevision: false },
    });
    expect(h.drafts.cleared).toEqual([]);
    expect(await h.inputEffects()).toEqual([]);
  }

  test("Draft edited while an approval is submitted", async () => {
    const g = await open(gate("define-gate"));
    const input = await approval(g.id);
    h.answerUnits.beforeStore(() => h.evidence.set(doc(), "changed", 4));
    expect(codeOf(await user.answer(g.id, input))).toBe("stale");
    await expectStillOpen(g.id);
  });

  test("Draft edited while Request changes is submitted", async () => {
    const g = await open(gate("define-gate"));
    const contentVersion = await versionOf(g.id);
    h.answerUnits.beforeStore(() => h.evidence.set(doc(), "changed", 4));
    const res = await user.requestChanges(g.id, { notes: "Split it", contentVersion });
    expect(codeOf(res)).toBe("stale");
    await expectStillOpen(g.id);
  });

  test("Finding opened while an approval is submitted", async () => {
    const g = await open(gate("plan-gate"));
    const input = await approval(g.id);
    h.answerUnits.beforeStore(() =>
      h.findings.set({ changeId: C1, phaseId: "plan", iteration: 1, review: "plan" }, [
        { id: "f1", title: "t", severity: "major", open: true },
      ]),
    );
    expect(codeOf(await user.answer(g.id, input))).toBe("open-findings");
    await expectStillOpen(g.id);
  });

  test("Checks run in the transaction", async () => {
    for (const [raw, optionId, reads] of [
      [question(), "a", ["evidence"]],
      [gate("define-gate"), "approve", ["evidence", "findings", "conditions"]],
      [gate("plan-gate"), "approve", ["plans", "evidence", "findings"]],
    ] as const) {
      const r = await open(raw);
      const contentVersion = await versionOf(r.id);
      const outside = h.answerUnits.readsOutside();
      const from = h.answerUnits.reads.length;
      must(await user.answer(r.id, { optionId, contentVersion }));
      expect(h.answerUnits.reads.slice(from)).toEqual([...reads]);
      expect(h.answerUnits.readsOutside()).toBe(outside);
    }
  });

  test("Plan written while an approval is submitted", async () => {
    const g = await open(gate("plan-gate"));
    const input = { ...(await approval(g.id)), proposal: ["edit"] };
    h.answerUnits.beforeStore(() => h.evidence.set(doc(), "changed", 4));
    expect(codeOf(await user.answer(g.id, input))).toBe("stale");
    expect(await planEdits()).toEqual([]);
    await expectStillOpen(g.id);
  });

  test("Proposal on another kind", async () => {
    const r = await open(question());
    const contentVersion = await versionOf(r.id);
    const res = await user.answer(r.id, { optionId: "a", proposal: [], contentVersion });
    expect(codeOf(res)).toBe("invalid-answer");
    await expectStillOpen(r.id);
  });
});
