import { describe, expect, test } from "bun:test";
import type { ChangeId } from "@livespec/contracts";
import {
  ChangesToken,
  DurableDocsToken,
  ReferenceSearchToken,
  RequestsToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { setup, writeRequirement, type World } from "./support/units-world.ts";

async function startedChange(w: World): Promise<ChangeId> {
  const changes = w.app.resolve(ChangesToken);
  const created = await changes.create(
    { projectId: w.projectId, base: "per-ip-cap", context: { summary: "Cap per IP" } },
    "user",
  );
  if (!created.ok) throw new Error(created.error.code);
  const started = await changes.start(created.value.id, "user");
  if (!started.ok) throw new Error(started.error.code);
  return created.value.id;
}

/** Merges the delta of `changeId` into the living docs. */
async function applyChange(w: World, changeId: ChangeId): Promise<void> {
  const applied = await w.app.resolve(DurableDocsToken).applyOnMerge(w.projectId, changeId);
  if (!applied.ok) throw new Error(applied.error.code);
}

/** Opens a blocking question about the started change `changeId` citing requirement `evidenceId`, under `key`. */
async function askCiting(w: World, changeId: ChangeId, evidenceId: string, key: string) {
  const change = await w.app.resolve(ChangesToken).get(changeId);
  if (!change.ok) throw new Error(change.error.code);
  if (change.value.state.stage !== "started") throw new Error("change is closed");
  const { phase } = change.value.state;
  return w.app.resolve(RequestsToken).open({
    projectId: w.projectId,
    kind: "question",
    subject: { kind: "change", changeId },
    origin: { phaseId: phase.phaseId, phaseKind: phase.kind, iteration: phase.iteration },
    content: {
      ask: "Keep the cap?",
      whyNow: "The limiter needs a rule",
      evidence: [{ kind: "requirement", id: evidenceId, version: 1 }],
      options: [
        { id: "a", label: "Yes", consequence: "The change goes on" },
        { id: "b", label: "No", consequence: "The change stops" },
      ],
      ifNotAnswered: { blocking: true, onLater: "The change waits" },
    },
    key,
  });
}

describe("durable docs references through the composition", () => {
  test("Durable docs item source feeds the index", async () => {
    const w = await setup();
    try {
      const changeId = await startedChange(w);
      await writeRequirement(w, changeId);
      await applyChange(w, changeId);

      const found = await w.app.resolve(ReferenceSearchToken).search(w.projectId, "req:per-ip");

      expect(found.map((r) => [r.kind, r.title, r.path])).toEqual([
        ["requirement", "Per-IP cap", "rate-limit"],
      ]);
    } finally {
      await w.dispose();
    }
  });

  test("Living requirement is evidence", async () => {
    const w = await setup();
    try {
      const changeId = await startedChange(w);
      const requirementId = await writeRequirement(w, changeId);

      const refused = await askCiting(w, changeId, requirementId, "doc-items:before-merge");
      await applyChange(w, changeId);
      const opened = await askCiting(w, changeId, requirementId, "doc-items:after-merge");

      expect(refused).toMatchObject({ ok: false, error: { code: "unresolved-evidence" } });
      expect(opened).toMatchObject({ ok: true });
    } finally {
      await w.dispose();
    }
  });
});
