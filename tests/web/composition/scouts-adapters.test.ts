import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { inMemorySessionRepository } from "@livespec/session-pool/fakes";
import type { NewSession, SessionRepository } from "@livespec/session-pool";
import {
  parentSessionsOf,
  poolSubjectOf,
} from "../../../apps/web/src/lib/server/composition/scouts-adapters.ts";

const shapingId = idOf("shaping", "sh1");
const subject = { kind: "shaping", shapingId } as const;
const at = (n: number) => new Date(Date.UTC(2026, 11, 30, 0, 0, n));

function session(id: string, over: Partial<NewSession> = {}): NewSession {
  return {
    id: idOf("session", id),
    projectId: idOf("project", "p1"),
    subject: { kind: "shaping", id: shapingId },
    role: "shaping",
    generation: 1,
    taskId: "shaping:sh1",
    cwd: "/w",
    work: { kind: "shaping" },
    phaseKind: null,
    pack: null,
    priority: "normal",
    paused: false,
    createdAt: at(1),
    ...over,
  };
}

async function seeded(repo: SessionRepository, rows: readonly NewSession[], failed: string[]) {
  for (const row of rows) await repo.insert(row);
  for (const id of failed) await repo.setState(idOf("session", id), "failed");
}

describe("Scout results in the app / parent sessions", () => {
  test("Latest session of the dispatcher's role", async () => {
    const repo = inMemorySessionRepository();
    await seeded(
      repo,
      [
        session("g1", { generation: 1, createdAt: at(1) }),
        session("g2", { generation: 2, createdAt: at(2) }),
        session("g3", { generation: 3, createdAt: at(3) }),
        session("sc", { role: "scout", generation: null, taskId: "t", createdAt: at(9) }),
      ],
      ["g2"],
    );
    await repo.setState(idOf("session", "g1"), "closed");
    const parents = parentSessionsOf(() => repo);
    const dispatcher = idOf("session", "g1");
    expect(await parents.latestOfRole(dispatcher, subject)).toEqual({
      id: idOf("session", "g3"),
      state: "pending",
    });
  });

  test("Latest of two, newest failed", async () => {
    const repo = inMemorySessionRepository();
    await seeded(
      repo,
      [session("g1", { generation: 1 }), session("g2", { generation: 2, createdAt: at(2) })],
      ["g2"],
    );
    const parents = parentSessionsOf(() => repo);
    expect(await parents.latestOfRole(idOf("session", "g1"), subject)).toEqual({
      id: idOf("session", "g2"),
      state: "failed",
    });
  });

  test("Unknown dispatcher has no latest", async () => {
    const parents = parentSessionsOf(() => inMemorySessionRepository());
    expect(await parents.latestOfRole(idOf("session", "nope"), subject)).toBeUndefined();
  });

  test("Subjects map to the pool's", () => {
    expect(poolSubjectOf(subject)).toEqual({ kind: "shaping", id: shapingId });
    const changeId = idOf("change", "c1");
    expect(poolSubjectOf({ kind: "change", changeId })).toEqual({ kind: "change", id: changeId });
  });
});
