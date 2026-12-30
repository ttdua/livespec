import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ProjectId } from "@livespec/contracts";
import { recordingLogger } from "@livespec/inputs/testing";
import type { DeltaOperationArg } from "@livespec/mcp";
import { parseReference } from "@livespec/references";
import { changeDraftsOf } from "../../../../apps/web/src/lib/server/composition/change-agent/delta.ts";
import {
  ChangesToken,
  DurableDocsToken,
  RequestsToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import {
  agentHarness,
  call,
  callerOf,
  livingItem,
  userAnswers,
  type AgentWorld,
} from "./support.ts";
import { storeDefineDrafts } from "../../support/define-drafts.ts";

const harness = agentHarness();
afterEach(() => harness.cleanUp());

const drafts = (w: AgentWorld) => changeDraftsOf(w.app);
const docsOf = (w: AgentWorld) => w.app.resolve(DurableDocsToken);
const draftOf = (w: AgentWorld) => docsOf(w).draft(w.projectId, w.changeId);

async function edit(w: AgentWorld, ops: readonly DeltaOperationArg[]) {
  const edited = await drafts(w).editDelta(callerOf(w), ops);
  if (!edited.ok) throw new Error(edited.error.code);
  return edited.value;
}

async function written(w: AgentWorld, fields: { problem?: string; design?: string }) {
  const done = await drafts(w).writeDocument(callerOf(w), fields);
  if (!done.ok) throw new Error(done.error.code);
  const reference = parseReference(done.value.reference);
  if (!reference.ok) throw new Error("not a reference");
  return reference.value;
}

const capabilityContent = (name: string) => ({ name, purpose: "Cap traffic", paths: [] });
const term = (name: string) => ({
  op: "add" as const,
  kind: "glossary-term" as const,
  content: { term: name, definition: `What ${name} means.` },
});
const decisionContent = (title: string) => ({
  title,
  body: "Because.",
  status: "accepted" as const,
  supersededBy: null,
});
const requirementContent = (capabilityId: ReturnType<typeof idOf<"doc">>) => ({
  capabilityId,
  name: "Per-IP cap",
  text: "Requests SHALL be capped per address.",
  scenarios: [JSON.parse('{"name":"Burst","when":["101 requests"],"then":["one is refused"]}')],
});

/** The id of the one item `search_project` finds for `query` with the given title. */
async function found(w: AgentWorld, query: string): Promise<string> {
  const result = await call(w, "search_project", { query });
  if (result.outcome !== "ok") throw new Error(result.outcome);
  const items = JSON.parse(JSON.stringify(result.data)) as { id: string; title: string }[];
  const item = items.find((i) => i.title.includes(query));
  if (item === undefined) throw new Error(`no item for ${query}`);
  return item.id;
}

describe("Change document tool", () => {
  test("Fields are written one at a time", async () => {
    const w = await harness.started();
    const first = await written(w, { problem: "Bursts" });
    const second = await written(w, { design: "Token bucket" });
    expect(first.id).toBe(`change-document:${w.changeId}`);
    expect(second.version).toBeGreaterThan(first.version);
    expect(await w.app.resolve(ChangesToken).document(w.changeId)).toMatchObject({
      problem: "Bursts",
      design: "Token bucket",
    });
  });

  test("Call without a field", async () => {
    const w = await harness.started();
    const done = await drafts(w).writeDocument(callerOf(w), {});
    expect(done).toMatchObject({ ok: false, error: { code: "invalid-document" } });
    expect(await w.app.resolve(ChangesToken).document(w.changeId)).toBeUndefined();
  });
});

describe("Spec delta tool", () => {
  test("Mixed operations", async () => {
    const w = await harness.started();
    const capabilityId = await livingItem(w, "capability", capabilityContent("limits"));
    const held = await livingItem(w, "requirement", requirementContent(capabilityId));
    const holder = idOf("change", "other-change");
    const lock = await docsOf(w).writeDelta({
      projectId: w.projectId,
      changeId: holder,
      op: "change",
      itemId: held,
      content: requirementContent(capabilityId),
    });
    expect(lock.ok).toBe(true);
    const outcome = await edit(w, [
      { op: "add", kind: "capability", content: capabilityContent("quotas") },
      { op: "change", item: held, kind: "requirement", content: requirementContent(capabilityId) },
      term("Burst"),
    ]);
    expect(outcome.applied.map((a) => a.index)).toEqual([0, 2]);
    expect(outcome.refused).toEqual([
      { index: 1, code: "spec-locked", message: expect.stringContaining(holder) },
    ]);
    const draft = await draftOf(w);
    expect(draft?.ops.map((o) => o.itemId).toSorted()).toEqual(
      outcome.applied.map((a) => idOf("doc", a.item)).toSorted(),
    );
    expect(outcome.reference).toBe(`ref:document/spec-delta%3A${w.changeId}@${draft?.revision}`);
  });

  test("Glossary term found by search", async () => {
    const w = await harness.started();
    const content = { term: "Burst", definition: "Many at once." };
    const itemId = await livingItem(w, "glossary-term", content);
    const id = await found(w, "Burst");
    expect(id).toBe(`term:${itemId}`);
    const outcome = await edit(w, [{ op: "change", item: id, kind: "glossary-term", content }]);
    expect(outcome.applied).toEqual([{ index: 0, item: itemId }]);
    expect((await draftOf(w))?.ops).toMatchObject([{ op: "change", itemId }]);
  });

  test("Successor found by search", async () => {
    const w = await harness.started();
    const successor = await livingItem(w, "decision", decisionContent("Token bucket"));
    const old = await livingItem(w, "decision", decisionContent("Fixed window"));
    const id = await found(w, "Token bucket");
    expect(id).toBe(`decision:${successor}`);
    const outcome = await edit(w, [
      {
        op: "change",
        item: await found(w, "Fixed window"),
        kind: "decision",
        content: {
          ...decisionContent("Fixed window"),
          status: "superseded",
          supersededBy: idOf("doc", id),
        },
      },
    ]);
    expect(outcome.applied).toEqual([{ index: 0, item: old }]);
    expect((await draftOf(w))?.ops).toMatchObject([{ content: { supersededBy: successor } }]);
    expect(await docsOf(w).validate(w.projectId, w.changeId)).toEqual([]);
  });

  test("a requirement's capability is accepted as search returns it", async () => {
    const w = await harness.started();
    const itemId = await livingItem(w, "capability", capabilityContent("limits"));
    const id = await found(w, "limits");
    const outcome = await edit(w, [
      { op: "add", kind: "requirement", content: requirementContent(idOf("doc", id)) },
      { op: "add", kind: "requirement", content: requirementContent(idOf("doc", `term:${id}`)) },
    ]);
    expect(outcome.refused).toEqual([]);
    expect((await draftOf(w))?.ops).toMatchObject([
      { content: { capabilityId: itemId } },
      { content: { capabilityId: itemId } },
    ]);
  });

  test("Wrong kind for an item", async () => {
    const w = await harness.started();
    const itemId = await livingItem(w, "constraints", { text: "No new service." });
    const outcome = await edit(w, [
      {
        op: "change",
        item: `constraints:${itemId}`,
        kind: "product",
        content: { text: "Other" },
      },
    ]);
    expect(outcome).toMatchObject({ applied: [], refused: [{ index: 0, code: "invalid-op" }] });
    expect(outcome.reference).toBeUndefined();
    expect(await draftOf(w)).toBeUndefined();
  });

  test("a refused operation is logged with its ids and code only", async () => {
    const logger = recordingLogger();
    const w = await harness.briefed({ logger });
    await edit(w, [
      { op: "remove", item: "term:doc-unknown" },
      { op: "remove", item: "secret words" },
      term("Burst"),
    ]);
    const ids = { projectId: w.projectId, changeId: w.changeId };
    expect(logger.logs.filter((log) => log.msg === "delta write refused")).toEqual([
      {
        level: "info",
        msg: "delta write refused",
        fields: { ...ids, itemId: "doc-unknown", code: "invalid-op" },
      },
      { level: "info", msg: "delta write refused", fields: { ...ids, code: "invalid-op" } },
    ]);
  });

  test("an item id that is no id is refused alone", async () => {
    const w = await harness.started();
    const outcome = await edit(w, [{ op: "remove", item: "no such item" }, term("Burst")]);
    expect(outcome.refused).toMatchObject([{ index: 0, code: "invalid-op" }]);
    expect(outcome.applied).toMatchObject([{ index: 1 }]);
  });
});

/** Opens the Define gate of the first iteration and has the user approve it. */
async function approveDefineGate(w: AgentWorld, projectId: ProjectId) {
  await storeDefineDrafts(w.app, projectId, w.changeId);
  const opened = await w.app.resolve(RequestsToken).open({
    projectId,
    kind: "define-gate",
    subject: { kind: "change", changeId: w.changeId },
    origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
    content: {
      ask: "Approve the spec?",
      whyNow: "Define is done",
      evidence: [
        { kind: "document", id: `spec-delta:${w.changeId}`, version: 1 },
        { kind: "change", id: w.changeId, version: 1 },
      ],
      ifNotAnswered: { blocking: true, onLater: "the change waits" },
    },
  });
  if (!opened.ok) throw new Error(opened.error.code);
  await userAnswers(w.app).approve(opened.value.id);
}

describe("Draft writes check the change in their transaction", () => {
  test("Delta write after an abandon", async () => {
    const w = await harness.started();
    const changes = w.app.resolve(ChangesToken);
    expect((await changes.abandon(w.changeId, "user")).ok).toBe(true);
    const edited = await drafts(w).editDelta(callerOf(w), [term("Burst")]);
    expect(edited).toMatchObject({ ok: false, error: { code: "change-closed" } });
    expect(await draftOf(w)).toBeUndefined();
    expect(await docsOf(w).locks(w.projectId)).toEqual([]);
    const document = await drafts(w).writeDocument(callerOf(w), { problem: "P" });
    expect(document).toMatchObject({ ok: false, error: { code: "change-closed" } });
  });

  test("Delta write after an approval", async () => {
    const w = await harness.started();
    await edit(w, [term("Burst")]);
    await approveDefineGate(w, w.projectId);
    const before = await draftOf(w);
    const edited = await drafts(w).editDelta(callerOf(w), [term("Quota")]);
    expect(edited).toMatchObject({ ok: false, error: { code: "gate-approved" } });
    expect(await draftOf(w)).toEqual(before);
  });
});
