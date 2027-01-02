import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { DeltaOperationArg } from "@livespec/mcp";
import { formatChip, formatReference, parseReference, type Reference } from "@livespec/references";
import type { ReferenceSearch, Resolution } from "@livespec/references/server";
import { changeDraftsOf } from "../../../../apps/web/src/lib/server/composition/change-agent/delta.ts";
import {
  changeDocumentReference,
  specDeltaReference,
  unitPlanReference,
  withDraftReferences,
  type DraftSources,
} from "../../../../apps/web/src/lib/server/composition/change-agent/draft-references.ts";
import {
  ChangesToken,
  ReferenceSearchToken,
  ToolCallsToken,
  UserAnswersToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { addTerm, requestedGate, writeDrafts } from "./gate-support.ts";
import { answerOf, planHarness, runsEnded, unitArg } from "./plan-support.ts";
import {
  agentHarness,
  bindingOf,
  call,
  callerOf,
  userAnswers,
  type AgentWorld,
} from "./support.ts";

const harness = agentHarness();
const plans = planHarness();
afterEach(async () => {
  await harness.cleanUp();
  await plans.cleanUp();
});

async function writeDocument(w: AgentWorld, problem: string): Promise<Reference> {
  const written = await w.app.resolve(ChangesToken).writeDocument(w.changeId, { problem }, "agent");
  if (!written.ok) throw new Error(written.error.code);
  return changeDocumentReference(w.changeId, written.value.version);
}

async function answered(w: AgentWorld, operations: readonly DeltaOperationArg[]) {
  const edited = await changeDraftsOf(w.app).editDelta(callerOf(w), operations);
  if (!edited.ok) throw new Error(edited.error.code);
  const [first] = edited.value.applied;
  if (first === undefined) throw new Error("nothing applied");
  return { item: first.item, reference: edited.value.reference ?? "" };
}

const read = (w: AgentWorld, reference: Reference) =>
  call(w, "read_item", { reference: formatReference(reference) });

describe("Drafts as references", () => {
  test("Reading the plan", async () => {
    const w = await plans.planning();
    const written = await answerOf(w, "write_plan", {
      units: [
        unitArg("form", w.requirementId, { buildMode: "subagent", difficulty: "high" }),
        unitArg("api", w.requirementId, { depends: ["form"], scenarios: [] }),
      ],
    });
    await runsEnded(w);

    const found = await call(w, "read_item", { reference: written.reference });

    expect(found).toMatchObject({
      outcome: "ok",
      data: {
        status: "current",
        item: { title: "Plan of per-ip-cap", state: "draft", version: 1 },
      },
    });
    expect(JSON.parse(JSON.stringify(found)).data.item.text).toBe(
      [
        [
          "## 1. form",
          "Difficulty: high",
          "Tags: none",
          "Build mode: subagent by main-agent",
          `Covers: ${w.requirementId}`,
          `Scenario: ${w.requirementId} Per-IP cap holds`,
          "Files: src/limits/form.ts",
          "Depends: none",
          "Verify: bun test src/limits/form.test.ts",
        ],
        [
          "## 2. api",
          "Difficulty: low",
          "Tags: none",
          "Build mode: inline by rules",
          `Covers: ${w.requirementId}`,
          "Files: src/limits/api.ts",
          "Depends: form",
          "Verify: bun test src/limits/api.test.ts",
        ],
      ]
        .map((lines) => lines.join("\n"))
        .join("\n\n"),
    );
  });

  test("a dropped unit is not read and a plan not written is missing", async () => {
    const w = await plans.planning();
    const search = w.app.resolve(ReferenceSearchToken);
    const unwritten = await search.resolve(w.projectId, unitPlanReference(w.changeId, 1));
    expect(unwritten.status).toBe("missing");
    const both = ["form", "api"].map((name) => unitArg(name, w.requirementId));
    await answerOf(w, "write_plan", { units: both });
    const written = await answerOf(w, "write_plan", { units: both.slice(0, 1) });
    await runsEnded(w);

    const found = await call(w, "read_item", { reference: written.reference });

    expect(JSON.stringify(found)).toContain("## 1. form");
    expect(JSON.stringify(found)).not.toContain("api");
  });

  test("a plan of another project is missing", async () => {
    const w = await plans.planning();
    const written = await answerOf(w, "write_plan", {
      units: [unitArg("form", w.requirementId)],
    });
    await runsEnded(w);
    const reference = parseReference(String(written.reference));
    if (!reference.ok) throw new Error("no reference");
    const search = w.app.resolve(ReferenceSearchToken);

    const found = await search.resolve(idOf("project", "other"), reference.value);

    expect(found.status).toBe("missing");
  });

  test("Reading the spec delta", async () => {
    const w = await harness.started();
    const capability = await answered(w, [
      {
        op: "add",
        kind: "capability",
        content: { name: "limits", purpose: "Cap traffic", paths: [] },
      },
    ]);
    const requirement = await answered(w, [
      {
        op: "add",
        kind: "requirement",
        content: {
          capabilityId: idOf("doc", capability.item),
          name: "Per-IP cap",
          text: "Requests SHALL be capped per address.",
          scenarios: [
            JSON.parse('{"name":"Burst","when":["101 requests"],"then":["one is refused"]}'),
          ],
        },
      },
    ]);
    const found = await call(w, "read_item", { reference: requirement.reference });
    expect(found).toMatchObject({
      outcome: "ok",
      data: {
        status: "current",
        item: { title: "Spec delta of per-ip-cap", state: "draft", version: 2 },
      },
    });
    for (const part of [
      `add requirement ${requirement.item}`,
      "Requests SHALL be capped per address.",
      "101 requests",
      "one is refused",
    ]) {
      expect(JSON.stringify(found)).toContain(part);
    }
  });

  test("An edit makes the gate stale", async () => {
    const w = await harness.started();
    await writeDrafts(w);
    const gate = await requestedGate(w);
    const { contentVersion } = await userAnswers(w.app).view(gate.requestId);
    await addTerm(w, "Quota");
    const approved = await w.app
      .resolve(UserAnswersToken)
      .answer(idOf("request", gate.requestId), { optionId: "approve", contentVersion });
    expect(approved).toMatchObject({ ok: false, error: { code: "stale" } });
    expect((await userAnswers(w.app).view(gate.requestId)).state.stage).toBe("open");
  });

  test("Draft of another project", async () => {
    const w = await harness.started();
    const reference = await writeDocument(w, "Burst traffic");
    const other = bindingOf(idOf("project", "p-other"), w.changeId, w.s1);
    const found = await w.app
      .resolve(ToolCallsToken)
      .call(other, "read_item", { reference: formatReference(reference) });
    expect(found).toMatchObject({ outcome: "ok", data: { status: "missing" } });
    expect(await read(w, reference)).toMatchObject({
      outcome: "ok",
      data: {
        status: "current",
        item: { title: "Change document of per-ip-cap", text: "## Problem\nBurst traffic" },
      },
    });
  });

  test("Drafts are not searched", async () => {
    const w = await harness.started();
    await writeDocument(w, "Burst traffic");
    const found = await w.app.resolve(ReferenceSearchToken).search(w.projectId, "Burst");
    expect(found.map((item) => item.id)).not.toContain(`change-document:${w.changeId}`);
  });

  test("a draft that was not written resolves as missing", async () => {
    const w = await harness.started();
    const search = w.app.resolve(ReferenceSearchToken);
    const found = await search.resolveMany(w.projectId, [
      changeDocumentReference(w.changeId, 1),
      specDeltaReference(w.changeId, 1),
      changeDocumentReference(idOf("change", "nope"), 1),
    ]);
    expect(found.map((r) => r.status)).toEqual(["missing", "missing", "missing"]);
  });
});

const PROJECT = idOf("project", "p1");
const CHANGE = idOf("change", "c1");
const DOCUMENT = changeDocumentReference(CHANGE, 1);
const DELTA = specDeltaReference(CHANGE, 4);
const OTHER = { kind: "requirement", id: "doc-9", version: 1 } as const;

/** A search that answers `missing` for everything and records what it was asked. */
function recordingSearch() {
  const asked: (readonly Reference[])[] = [];
  const missing = (ref: Reference): Resolution => ({
    status: "missing",
    referencedVersion: ref.version,
  });
  const chipsOf = (text: string) =>
    [OTHER, DOCUMENT]
      .filter((ref) => text.includes(formatReference(ref)))
      .map((reference) => ({
        chip: { label: "x", reference, start: 0, end: 0 },
        resolution: missing(reference),
      }));
  const search: ReferenceSearch = {
    search: async () => [],
    resolve: async (_p, ref) => {
      asked.push([ref]);
      return missing(ref);
    },
    resolveMany: async (_p, refs) => {
      asked.push(refs);
      return refs.map(missing);
    },
    resolveText: async (_p, text) => chipsOf(text),
    resolveTexts: async (_p, texts) => texts.map(chipsOf),
  };
  return { search, asked };
}

const sources: DraftSources = {
  plans: { plan: async () => undefined, units: async () => [] },
  changes: {
    get: async () => ({
      id: CHANGE,
      projectId: PROJECT,
      name: "cap",
      createdAt: new Date(0),
      priority: "normal",
      dependsOn: [],
      context: { summary: "s", references: [], notes: [] },
      state: { stage: "not-started" },
      version: 1,
    }),
    document: async () => ({
      changeId: CHANGE,
      problem: "P",
      version: 2,
      updatedAt: new Date(0),
    }),
  },
  docs: { draft: async () => undefined },
};

describe("the wrapped search", () => {
  test("keeps the order and the duplicates of a mixed batch", async () => {
    const { search, asked } = recordingSearch();
    const found = await withDraftReferences(search, sources).resolveMany(PROJECT, [
      OTHER,
      DOCUMENT,
      DELTA,
      OTHER,
      DOCUMENT,
    ]);
    expect(found.map((r) => [r.status, r.referencedVersion])).toEqual([
      ["missing", 1],
      ["changed", 1],
      ["missing", 4],
      ["missing", 1],
      ["changed", 1],
    ]);
    expect(asked).toEqual([[OTHER, OTHER]]);
  });

  test("hands every other reference to the search unchanged", async () => {
    const { search, asked } = recordingSearch();
    await withDraftReferences(search, sources).resolve(PROJECT, OTHER);
    expect(asked).toEqual([[OTHER]]);
  });

  test("resolves the drafts named by chips of a text and of several texts", async () => {
    const wrapped = withDraftReferences(recordingSearch().search, sources);
    const text = `${formatChip("a", OTHER)} ${formatChip("b", DOCUMENT)}`;
    const one = await wrapped.resolveText(PROJECT, text);
    const many = await wrapped.resolveTexts(PROJECT, ["none", text]);
    expect(one.map((c) => c.resolution.status)).toEqual(["missing", "changed"]);
    expect(many.map((chips) => chips.map((c) => c.resolution.status))).toEqual([
      [],
      ["missing", "changed"],
    ]);
  });
});
