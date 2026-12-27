import { describe, expect, test } from "bun:test";
import type { ChangeId, DocId } from "@livespec/contracts";
import {
  ChangesToken,
  DialogItemSourcesToken,
  DurableDocsToken,
  RequestsToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { setup, writeRequirement, type World } from "./support/units-world.ts";

async function startedChange(w: World, base: string): Promise<ChangeId> {
  const changes = w.app.resolve(ChangesToken);
  const created = await changes.create(
    { projectId: w.projectId, base, context: { summary: "Cap per IP" } },
    "user",
  );
  if (!created.ok) throw new Error(created.error.code);
  const started = await changes.start(created.value.id, "user");
  if (!started.ok) throw new Error(started.error.code);
  return created.value.id;
}

async function applyChange(w: World, changeId: ChangeId): Promise<void> {
  const applied = await w.app.resolve(DurableDocsToken).applyOnMerge(w.projectId, changeId);
  if (!applied.ok) throw new Error(applied.error.code);
}

/** Gives the living requirement a new version through a second change. */
async function reviseRequirement(w: World, requirementId: DocId): Promise<void> {
  const changeId = await startedChange(w, "tighter-cap");
  const living = await w.app.resolve(DurableDocsToken).living(w.projectId);
  const capability = living.find((item) => item.kind === "capability");
  const written = await w.app.resolve(DurableDocsToken).writeDelta({
    projectId: w.projectId,
    changeId,
    op: "change",
    itemId: requirementId,
    content: {
      capabilityId: capability?.id,
      name: "Per-IP cap",
      text: "It SHALL cap harder.",
      // oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
      scenarios: [{ name: "Over cap", when: ["a client exceeds"], then: ["it is refused"] }],
    },
  });
  if (!written.ok) throw new Error(written.error.message);
  await applyChange(w, changeId);
}

async function askCiting(w: World, changeId: ChangeId, requirementId: DocId) {
  const change = await w.app.resolve(ChangesToken).get(changeId);
  if (!change.ok) throw new Error(change.error.code);
  if (change.value.state.stage !== "started") throw new Error("change is closed");
  const { phase } = change.value.state;
  const opened = await w.app.resolve(RequestsToken).open({
    projectId: w.projectId,
    kind: "question",
    subject: { kind: "change", changeId },
    origin: { phaseId: phase.phaseId, phaseKind: phase.kind, iteration: phase.iteration },
    content: {
      ask: "Keep the cap?",
      whyNow: "The limiter needs a rule",
      evidence: [{ kind: "requirement", id: requirementId, version: 1 }],
      options: [
        { id: "a", label: "Yes", consequence: "The change goes on" },
        { id: "b", label: "No", consequence: "The change stops" },
      ],
      ifNotAnswered: { blocking: true, onLater: "The change waits" },
    },
    key: "request-dialog:resolves",
  });
  if (!opened.ok) throw new Error(opened.error.code);
  return opened.value.id;
}

describe("request dialog through the composition", () => {
  test("Request dialog resolves", async () => {
    const w = await setup();
    try {
      const changeId = await startedChange(w, "per-ip-cap");
      const requirementId = await writeRequirement(w, changeId);
      await applyChange(w, changeId);
      const id = await askCiting(w, changeId, requirementId);
      const source = w.app.resolve(DialogItemSourcesToken).get("request");
      if (source === undefined) throw new Error("no request source");
      const loaded = await source.load(id);
      let fired = 0;
      const off = source.watch(id, () => (fired += 1));

      await reviseRequirement(w, requirementId);
      off();

      expect(loaded?.title).toBe("Keep the cap?");
      expect(fired).toBeGreaterThan(0);
      expect(await source.version?.(id)).not.toBe(loaded?.version);
    } finally {
      await w.dispose();
    }
  });
});
