import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { Change, TimelineStep } from "../../src/domain/change.ts";
import type { ChangeRepository } from "../../src/server/ports.ts";

type Setup = () => Promise<{ repo: ChangeRepository; dispose: () => Promise<void> }>;

const P1 = idOf("project", "p1");
const id = (raw: string) => idOf("change", raw);

export function changeOf(raw: string, name: string, overrides: Partial<Change> = {}): Change {
  return {
    id: id(raw),
    projectId: P1,
    name,
    createdAt: new Date(1000),
    priority: "normal",
    dependsOn: [],
    context: { summary: "s", references: ["r1"], notes: ["n1"] },
    state: { stage: "not-started" },
    version: 1,
    ...overrides,
  };
}

export const STARTED: Change["state"] = {
  stage: "started",
  pin: { packId: "superpowers", versionId: "v1", number: 3 },
  phase: { phaseId: "build", kind: "build", iteration: 2 },
  paused: true,
  mainSessionOpened: true,
  startedAt: new Date(5000),
  changeIterations: 1,
  leftPlan: true,
  phaseIterations: { specify: 1, build: 2 },
};

function step(changeId: string, seq: number, kind: TimelineStep["kind"], at = 100 + seq) {
  return {
    changeId: id(changeId),
    seq,
    kind,
    at: new Date(at),
    actor: "user",
  } satisfies TimelineStep;
}

export function describeChangeRepositoryContract(label: string, setup: Setup): void {
  describe(`change repository contract: ${label}`, () => {
    let repo: ChangeRepository;
    let dispose: () => Promise<void>;
    beforeEach(async () => {
      ({ repo, dispose } = await setup());
    });
    afterEach(() => dispose());

    test("the document of a change round-trips and a save replaces it", async () => {
      await repo.insert(changeOf("a", "alpha"));
      expect(await repo.document(id("a"))).toBeUndefined();
      const first = { changeId: id("a"), problem: "p", version: 1, updatedAt: new Date(2000) };
      await repo.saveDocument(first);
      expect(await repo.document(id("a"))).toEqual(first);
      const second = {
        changeId: id("a"),
        problem: "p",
        scope: "s",
        outOfScope: "o",
        design: "d",
        version: 2,
        updatedAt: new Date(3000),
      };
      await repo.saveDocument(second);
      expect(await repo.document(id("a"))).toEqual(second);
    });

    test("insert and get round-trip state, dependencies and dates", async () => {
      await repo.insert(changeOf("a", "alpha"));
      const full = changeOf("b", "beta", {
        dependsOn: [id("a")],
        followUpOf: id("a"),
        shapingId: idOf("shaping", "sh1"),
        priority: "urgent",
        state: STARTED,
        version: 4,
      });
      await repo.insert(full);
      expect(await repo.get(id("b"))).toEqual(full);
      expect(await repo.get(id("zzz"))).toBeUndefined();
    });

    test("started() lists started changes only", async () => {
      await repo.insert(changeOf("new", "not-started"));
      await repo.insert(changeOf("b", "beta", { state: STARTED, createdAt: new Date(2000) }));
      await repo.insert(
        changeOf("a", "alpha", { state: STARTED, projectId: idOf("project", "p2") }),
      );
      await repo.insert(
        changeOf("c", "gamma", {
          state: { stage: "closed", outcome: { kind: "abandoned" }, closedAt: new Date(20) },
        }),
      );
      expect((await repo.started()).map((c) => c.id)).toEqual([id("a"), id("b")]);
    });

    test("closed state round-trips", async () => {
      const closed = changeOf("c", "gamma", {
        state: {
          stage: "closed",
          outcome: { kind: "merged", sha: "abc" },
          pin: { packId: "p", versionId: "v", number: 1 },
          phase: { phaseId: "ship", kind: "ship", iteration: 1 },
          startedAt: new Date(10),
          closedAt: new Date(20),
        },
      });
      await repo.insert(closed);
      expect(await repo.get(id("c"))).toEqual(closed);
    });

    test("byIds, byProject", async () => {
      await repo.insert(changeOf("a", "alpha"));
      await repo.insert(changeOf("b", "beta", { createdAt: new Date(2000) }));
      await repo.insert(changeOf("c", "gamma", { projectId: idOf("project", "p2") }));
      expect((await repo.byIds([id("b"), id("a"), id("none")])).map((c) => c.name)).toEqual([
        "beta",
        "alpha",
      ]);
      expect((await repo.byProject(P1)).map((c) => c.name)).toEqual(["alpha", "beta"]);
    });

    test("names include closed changes", async () => {
      await repo.insert(
        changeOf("a", "alpha", {
          state: { stage: "closed", outcome: { kind: "abandoned" }, closedAt: new Date(1) },
        }),
      );
      await repo.insert(changeOf("b", "beta"));
      expect(await repo.names(P1)).toEqual(new Set(["alpha", "beta"]));
    });

    test("unique index refuses a duplicate name", async () => {
      await repo.insert(changeOf("a", "alpha"));
      await expect(repo.insert(changeOf("b", "alpha"))).rejects.toThrow();
      await repo.insert(changeOf("c", "alpha", { projectId: idOf("project", "p2") }));
    });

    test("a duplicate key is refused and byKey finds the change", async () => {
      await repo.insert(changeOf("a", "alpha"), "k1");
      await expect(repo.insert(changeOf("b", "beta"), "k1")).rejects.toThrow();
      expect((await repo.byKey(P1, "k1"))?.id).toBe(id("a"));
      expect(await repo.byKey(P1, "other")).toBeUndefined();
    });

    test("save writes with the expected version and refuses a stale one", async () => {
      await repo.insert(changeOf("a", "alpha"));
      const next = changeOf("a", "alpha", { version: 2, dependsOn: [id("x")], state: STARTED });
      expect(await repo.save(next, 1)).toBe(true);
      expect(await repo.get(id("a"))).toEqual(next);
      expect(await repo.save({ ...next, version: 3 }, 1)).toBe(false);
      expect((await repo.get(id("a")))?.version).toBe(2);
    });

    test("appendSteps keeps seq order and detail fields", async () => {
      await repo.insert(changeOf("a", "alpha"));
      const full: TimelineStep = {
        ...step("a", 2, "phase-returned"),
        phaseId: "build",
        phaseKind: "build",
        iteration: 2,
        reason: "why",
        detail: "d",
      };
      await repo.appendSteps([full, step("a", 1, "created")]);
      expect(await repo.timeline(id("a"))).toEqual([step("a", 1, "created"), full]);
    });

    test("stepsOfKind selects by project and kind", async () => {
      await repo.insert(changeOf("a", "alpha"));
      await repo.insert(changeOf("c", "gamma", { projectId: idOf("project", "p2") }));
      await repo.appendSteps([step("a", 1, "created"), step("a", 2, "dependency-wait")]);
      await repo.appendSteps([step("c", 1, "dependency-wait")]);
      expect((await repo.stepsOfKind(P1, "dependency-wait")).map((s) => s.changeId)).toEqual([
        id("a"),
      ]);
    });

    test("lastStepAt returns the latest step time per change of the project", async () => {
      await repo.insert(changeOf("a", "alpha"));
      await repo.insert(changeOf("b", "beta"));
      await repo.insert(changeOf("c", "gamma", { projectId: idOf("project", "p2") }));
      await repo.insert(changeOf("d", "delta"));
      await repo.appendSteps([step("a", 1, "created", 100), step("a", 2, "started", 300)]);
      await repo.appendSteps([step("b", 1, "created", 200)]);
      await repo.appendSteps([step("c", 1, "created", 900)]);
      const last = await repo.lastStepAt(P1);
      expect(last.size).toBe(2);
      expect(last.get(id("a"))).toEqual(new Date(300));
      expect(last.get(id("b"))).toEqual(new Date(200));
    });

    const closedOf = (
      key: string,
      name: string,
      outcome: { kind: "merged"; sha: string } | { kind: "abandoned" },
      createdAt: number,
    ) =>
      changeOf(key, name, {
        createdAt: new Date(createdAt),
        state: {
          stage: "closed",
          outcome,
          ...(outcome.kind === "merged"
            ? {
                pin: { packId: "p", versionId: "v", number: 1 },
                phase: { phaseId: "ship", kind: "ship" as const, iteration: 1 },
                startedAt: new Date(1),
              }
            : {}),
          closedAt: new Date(2),
        },
      });

    test("openByProject skips closed changes, keeps order", async () => {
      await repo.insert(changeOf("a", "alpha", { createdAt: new Date(100) }));
      await repo.insert(closedOf("m", "merged", { kind: "merged", sha: "abc" }, 150));
      await repo.insert(changeOf("b", "beta", { createdAt: new Date(200), state: STARTED }));
      await repo.insert(closedOf("x", "abandoned", { kind: "abandoned" }, 250));
      expect((await repo.openByProject(P1)).map((c) => c.name)).toEqual(["alpha", "beta"]);
      expect((await repo.byProject(P1)).map((c) => c.name)).toEqual([
        "alpha",
        "merged",
        "beta",
        "abandoned",
      ]);
    });

    test("closedSince returns closed changes from the time on, last closed first", async () => {
      const closedAt = (
        raw: string,
        name: string,
        outcome: "merged" | "abandoned",
        at: number,
        projectId = P1,
      ) =>
        changeOf(raw, name, {
          projectId,
          state: {
            stage: "closed",
            outcome: outcome === "merged" ? { kind: "merged", sha: "abc" } : { kind: "abandoned" },
            closedAt: new Date(at),
          },
        });
      await repo.insert(changeOf("a", "open"));
      await repo.insert(closedAt("y", "early", "abandoned", 10));
      await repo.insert(closedAt("x", "mid", "abandoned", 20));
      await repo.insert(closedAt("m", "late", "merged", 30));
      await repo.insert(closedAt("o", "other", "merged", 40, idOf("project", "p2")));
      await repo.insert(closedAt("z", "tie-z", "merged", 30));
      await repo.insert(closedAt("k", "tie-k", "abandoned", 30));
      const closed = await repo.closedSince(P1, new Date(20));
      expect(closed.map((c) => c.id)).toEqual([id("k"), id("m"), id("z"), id("x")]);
      expect(closed.map((c) => [c.name, c.outcome, c.closedAt.getTime()])).toEqual([
        ["tie-k", "abandoned", 30],
        ["late", "merged", 30],
        ["tie-z", "merged", 30],
        ["mid", "abandoned", 20],
      ]);
      expect(await repo.closedSince(idOf("project", "nobody"), new Date(0))).toEqual([]);
    });

    test("lastStepAt and stepsOfKind with openOnly skip closed changes", async () => {
      await repo.insert(changeOf("a", "alpha"));
      await repo.insert(closedOf("m", "merged", { kind: "merged", sha: "abc" }, 1));
      await repo.appendSteps([step("a", 1, "dependency-wait", 100)]);
      await repo.appendSteps([step("m", 1, "dependency-wait", 200)]);
      const open = { openOnly: true };
      expect([...(await repo.lastStepAt(P1, open)).keys()]).toEqual([id("a")]);
      expect([...(await repo.lastStepAt(P1)).keys()].toSorted()).toEqual([id("a"), id("m")]);
      expect((await repo.stepsOfKind(P1, "dependency-wait", open)).map((s) => s.changeId)).toEqual([
        id("a"),
      ]);
      expect(await repo.stepsOfKind(P1, "dependency-wait")).toHaveLength(2);
    });

    test("bumpBoard starts at 1 from 0", async () => {
      expect(await repo.board(P1)).toBe(0);
      expect(await repo.bumpBoard(P1)).toBe(1);
      expect(await repo.bumpBoard(P1)).toBe(2);
      expect(await repo.board(P1)).toBe(2);
    });
  });
}
