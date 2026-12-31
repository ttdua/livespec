import { describe, expect, test } from "bun:test";
import { domainError, err, idOf, ok } from "@livespec/contracts";
import type { RequestView } from "@livespec/requests";
import { createDefineGate } from "../../../apps/web/src/lib/features/define-gate/server/define-gate.service.ts";
import { draftOf, DRAFT_IDS, living, rewrite, sources, startedChange } from "./gate-sources.ts";

const ID = idOf("request", "request_1");

/** A gate whose delta is edited after its `edits` first reads; the content version follows. */
function gate({ edits = 0, kind }: { edits?: number; kind?: RequestView["kind"] } = {}) {
  let revision = 1;
  let text = "It SHALL cap harder.";
  const reads = { draft: 0, living: 0 };
  const view = (): RequestView => ({
    id: ID,
    projectId: idOf("project", "p"),
    kind: kind ?? "define-gate",
    subject: { kind: "change", changeId: idOf("change", "c") },
    origin: {},
    content: {
      ask: "Approve?",
      whyNow: "Done",
      evidence: [],
      options: [],
      briefing: [],
      ifNotAnswered: { blocking: true, onLater: "Waits" },
      allowOwnAnswer: false,
    },
    state: { stage: "open", awaitingRevision: false },
    round: 1,
    revision: 1,
    version: revision,
    openedAt: new Date(0),
    contentVersion: `1|spec-delta@${revision}`,
    rounds: [],
    thread: [],
    evidence: [],
    claims: [],
  });
  const service = createDefineGate({
    requests: {
      get: async (id) => (id === ID ? ok(view()) : err(domainError("request-not-found", "no"))),
    },
    changes: {
      get: async () =>
        ok({
          id: idOf("change", "c"),
          projectId: idOf("project", "p"),
          name: "cap",
          createdAt: new Date(0),
          priority: "normal",
          dependsOn: [],
          context: { summary: "s", references: [], notes: [] },
          state: startedChange.state,
          version: 1,
        }),
      document: async () => sources.document,
    },
    docs: {
      living: async () => {
        reads.living += 1;
        return living;
      },
      draft: async () => {
        reads.draft += 1;
        const draft = { ...draftOf(), revision, ops: [rewrite(text)] };
        if (reads.draft <= edits) {
          revision += 1;
          text = `Edit ${reads.draft}.`;
        }
        return draft;
      },
    },
    draftIds: () => DRAFT_IDS,
  });
  return { service, reads };
}

const shownText = async (service: ReturnType<typeof gate>["service"]) => {
  const view = await service.view(ID);
  if (view?.delta.kind !== "shown") throw new Error("no delta");
  const [entry] = view.delta.capabilities[0]?.requirements ?? [];
  const added = entry?.fields[0]?.diff.filter((part) => part.kind === "added");
  return { contentVersion: view.contentVersion, added: added?.map((part) => part.text).join("") };
};

describe("define gate service", () => {
  test("Edit during the read", async () => {
    const { service, reads } = gate({ edits: 1 });
    const shown = await shownText(service);
    expect(shown.contentVersion).toBe("1|spec-delta@2");
    expect(shown.added).toContain("Edit 1");
    expect(reads).toEqual({ draft: 2, living: 2 });
  });

  test("an unchanged gate is read once", async () => {
    const { service, reads } = gate();
    expect((await shownText(service)).contentVersion).toBe("1|spec-delta@1");
    expect(reads).toEqual({ draft: 1, living: 1 });
  });

  test("Request of another kind", async () => {
    expect(await gate({ kind: "question" }).service.view(ID)).toBeUndefined();
    expect(await gate().service.view(idOf("request", "request_2"))).toBeUndefined();
  });
});
