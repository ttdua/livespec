import { afterEach, describe, expect, test } from "bun:test";
import { idOf, isRecord } from "@livespec/contracts";
import { requirement } from "../../../../apps/web/src/lib/features/dev-fixture/server/specs-seed.ts";
import {
  ChangesToken,
  DurableDocsToken,
  RequestsToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { holderOf } from "../support/restarts.ts";
import {
  agentHarness,
  agentOf,
  closeAgents,
  settled,
  userAnswers,
  type Agent,
  type Running,
} from "./support.ts";

const harness = agentHarness();
afterEach(async () => {
  await closeAgents();
  await harness.cleanUp();
});

const GATE = { ask: "Approve the spec?", whyNow: "Define is done", ifLater: "It waits" };
const NOTES = "Name the limit";

const requirementOf = (capabilityId: unknown, text: string) =>
  requirement(idOf("doc", String(capabilityId)), "Per-IP cap", text);

/** The items an `edit_spec_delta` call applied, none refused. */
async function edited(agent: Agent, operation: Record<string, unknown>): Promise<unknown> {
  const data = await agent.ok("edit_spec_delta", { operations: [operation] });
  expect(data.refused).toEqual([]);
  const [applied]: unknown[] = Array.isArray(data.applied) ? data.applied : [];
  if (!isRecord(applied)) throw new Error("nothing applied");
  return applied.item;
}

/** Writes the document and a delta of one capability with one requirement; returns their ids. */
async function writeSpec(agent: Agent) {
  await agent.ok("write_change_document", { problem: "Burst traffic", scope: "The API" });
  const capabilityId = await edited(agent, {
    op: "add",
    kind: "capability",
    content: { name: "rate-limit", purpose: "Caps requests.", paths: ["src/limits/**"] },
  });
  const requirementId = await edited(agent, {
    op: "add",
    kind: "requirement",
    content: requirementOf(capabilityId, "Requests SHALL be capped."),
  });
  return { capabilityId, requirementId };
}

const narrow = (agent: Agent, ids: Awaited<ReturnType<typeof writeSpec>>) =>
  edited(agent, {
    op: "change",
    item: ids.requirementId,
    kind: "requirement",
    content: requirementOf(ids.capabilityId, "Each IP SHALL get 100 requests a minute."),
  });

const gatesOf = async ({ app, projectId, changeId }: Running) =>
  (await app.resolve(RequestsToken).listByItem(projectId, { kind: "change", changeId })).filter(
    (request) => request.kind === "define-gate",
  );

const draftsOf = async ({ app, projectId, changeId }: Running) => ({
  document: await app.resolve(ChangesToken).document(changeId),
  delta: await app.resolve(DurableDocsToken).draft(projectId, changeId),
});

describe("Main agent tools in the app", () => {
  test("From Start to an approved Define gate", async () => {
    const w = await harness.started();
    const agent = await agentOf(w, w.s1);
    const spec = await writeSpec(agent);
    const asked = await agent.ok("request_gate", GATE);
    expect(asked.round).toBe(1);

    await userAnswers(w.app).requestChanges(String(asked.requestId), NOTES);
    await narrow(agent, spec);
    expect(await agent.ok("request_gate", GATE)).toEqual({ requestId: asked.requestId, round: 2 });
    await userAnswers(w.app).approve(String(asked.requestId));

    expect(await gatesOf(w)).toMatchObject([{ id: asked.requestId, round: 2, state: "answered" }]);
    const answered = await userAnswers(w.app).view(String(asked.requestId));
    expect(answered.state).toMatchObject({ stage: "answered", answer: { optionId: "approve" } });
    const before = await draftsOf(w);
    const late = await agent.answerOf("edit_spec_delta", {
      operations: [{ op: "remove", item: spec.requirementId }],
    });
    expect(late).toMatchObject({
      failed: true,
      text: "refused: the gate of this iteration is approved",
    });
    expect(await draftsOf(w)).toEqual(before);
  });

  describe.each([
    { agent: "an agent that resumes", resumes: true },
    { agent: "an agent whose resume fails", resumes: false },
  ])("$agent", ({ resumes }) => {
    test("Restart before the approval", async () => {
      const w = await harness.started();
      const first = await agentOf(w, w.s1);
      const spec = await writeSpec(first);
      const asked = await first.ok("request_gate", GATE);
      await userAnswers(w.app).requestChanges(String(asked.requestId), NOTES);
      await settled(w, w.changeId, w.s1);
      const drafts = await draftsOf(w);
      expect(drafts.document).toBeDefined();
      expect(drafts.delta?.ops).toHaveLength(2);
      await harness.stop(w.app);

      const after = {
        ...(await harness.restart(resumes)),
        projectId: w.projectId,
        changeId: w.changeId,
      };
      const current = await holderOf(after.app, w.changeId);
      expect(current === w.s1).toBe(resumes);
      await settled(after, w.changeId, current);
      expect(await draftsOf(after)).toEqual(drafts);

      const agent = await agentOf(after, current);
      if (!resumes) {
        // Nothing the successor was told holds the notes: its status is where it reads them.
        const delivered = after.port.delivered(current).map((d) => d.text);
        expect(delivered).not.toEqual([]);
        const told = [...delivered, ...after.port.receivedPreambles(current)];
        expect(told).not.toContainEqual(expect.stringContaining(NOTES));
      }
      expect((await agent.ok("get_status")).openRequests).toMatchObject([
        { id: asked.requestId, awaitingRevision: true, requestedChanges: { notes: NOTES } },
      ]);
      await narrow(agent, spec);
      expect(await agent.ok("request_gate", GATE)).toEqual({
        requestId: asked.requestId,
        round: 2,
      });
      expect(await gatesOf(after)).toMatchObject([
        { id: asked.requestId, round: 2, state: "open", awaitingRevision: false },
      ]);
    });
  });
});
