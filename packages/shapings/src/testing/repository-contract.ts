import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { Finding, RelatedIssue, Shaping, ShapingStep } from "../domain/shaping.ts";
import type { ShapingRepository, StoredSource } from "../server/ports.ts";

type Setup = () => Promise<{ repo: ShapingRepository; close: () => Promise<void> }>;

const P1 = idOf("project", "p1");
const P2 = idOf("project", "p2");
const id = (raw: string) => idOf("shaping", raw);

export function shapingOf(raw: string, overrides: Partial<Shaping> = {}): Shaping {
  return {
    id: id(raw),
    projectId: P1,
    title: `Shaping ${raw}`,
    openedAt: new Date(1000),
    updatedAt: new Date(1000),
    pin: { packId: "agent-skills", versionId: "v2", number: 2 },
    round: 1,
    state: { stage: "queued" },
    version: 1,
    ...overrides,
  };
}

export const ACTIVE: Shaping["state"] = {
  stage: "active",
  activatedAt: new Date(2000),
  review: { requestId: idOf("request", "r1") },
};

const BRIEF: NonNullable<Shaping["brief"]> = {
  decisions: ["use a token bucket"],
  changes: [
    {
      base: "rate-limit",
      intent: "limit",
      scope: "api",
      outOfScope: "ui",
      affected: ["src/api.ts"],
      constraints: ["fast"],
      openQuestions: ["burst?"],
      priority: "high",
      dependsOn: [{ proposed: 1 }, { change: idOf("change", "c9") }],
      tags: ["backend"],
      covers: [12],
    },
  ],
  amendments: [{ changeId: idOf("change", "c1"), note: "also #12", covers: [12] }],
};

const source = (seq: number, number: number, version: string): StoredSource => ({
  kind: "issue",
  number,
  version,
  title: `issue ${number}`,
  seq,
  addedAt: new Date(100 + seq),
});

const step = (shaping: string, seq: number, kind: ShapingStep["kind"]): ShapingStep => ({
  shapingId: id(shaping),
  seq,
  kind,
  at: new Date(100 + seq),
  actor: "user",
  round: 1,
});

const finding = (seq: number, status: Finding["status"]): Finding => ({
  seq,
  claim: `claim ${seq}`,
  status,
  evidence: [
    { kind: "file", path: "a.ts", line: 3 },
    { kind: "command", command: "ls", output: "x" },
    { kind: "link", url: "https://example.test" },
  ],
  round: 1,
  recordedAt: new Date(300 + seq),
});

const related = (number: number, reason: string): RelatedIssue => ({
  number,
  title: `issue ${number}`,
  state: "open",
  reason,
});

export function describeShapingRepositoryContract(label: string, setup: Setup): void {
  describe(`shaping repository contract: ${label}`, () => {
    let repo: ShapingRepository;
    let close: () => Promise<void>;
    beforeEach(async () => {
      ({ repo, close } = await setup());
    });
    afterEach(() => close());

    test("insert and get round-trip every stage, pin, brief and sources", async () => {
      const approved = shapingOf("c", {
        brief: BRIEF,
        version: 5,
        state: {
          stage: "approved",
          activatedAt: new Date(2000),
          closedAt: new Date(3000),
          outcome: {
            created: [{ id: idOf("change", "c2"), name: "rate-limit", index: 0 }],
            amended: [{ id: idOf("change", "c1"), name: "add-login" }],
            noChangeReason: "none",
          },
        },
      });
      const declinedQueued = shapingOf("d", {
        state: { stage: "declined", closedAt: new Date(3000), reason: "dup" },
      });
      const declinedActive = shapingOf("e", {
        state: {
          stage: "declined",
          activatedAt: new Date(2000),
          closedAt: new Date(3000),
          reason: "no",
        },
      });
      const active = shapingOf("b", { state: ACTIVE, brief: BRIEF });
      const bare = shapingOf("f", { state: { stage: "active", activatedAt: new Date(2000) } });
      const msg: StoredSource = {
        kind: "message",
        messageId: "m-7",
        version: "1",
        seq: 2,
        addedAt: new Date(7),
      };
      await repo.insert(shapingOf("a"), [source(1, 12, "v1"), msg]);
      for (const s of [active, approved, declinedQueued, declinedActive, bare]) {
        await repo.insert(s, []);
      }
      expect(await repo.get(id("a"))).toEqual(shapingOf("a"));
      for (const s of [active, approved, declinedQueued, declinedActive, bare]) {
        expect(await repo.get(s.id)).toEqual(s);
      }
      expect(await repo.sources(id("a"))).toEqual([source(1, 12, "v1"), msg]);
      expect(await repo.get(id("zzz"))).toBeUndefined();
    });

    test("byKey finds the Shaping and a duplicate key in a project is refused", async () => {
      await repo.insert(shapingOf("a"), [], "k1");
      await expect(repo.insert(shapingOf("b"), [], "k1")).rejects.toThrow();
      await repo.insert(shapingOf("c", { projectId: P2 }), [], "k1");
      expect((await repo.byKey(P1, "k1"))?.id).toBe(id("a"));
      expect((await repo.byKey(P2, "k1"))?.id).toBe(id("c"));
      expect(await repo.byKey(P1, "other")).toBeUndefined();
    });

    test("a duplicate id is refused", async () => {
      await repo.insert(shapingOf("a"), []);
      await expect(repo.insert(shapingOf("a"), [])).rejects.toThrow();
    });

    test("save writes with the expected version and refuses a stale one", async () => {
      await repo.insert(shapingOf("a"), []);
      const next = shapingOf("a", { version: 2, state: ACTIVE, brief: BRIEF, round: 2 });
      expect(await repo.save(next, 1)).toBe(true);
      expect(await repo.get(id("a"))).toEqual(next);
      expect(await repo.save({ ...next, version: 3 }, 1)).toBe(false);
      expect((await repo.get(id("a")))?.version).toBe(2);
      expect(await repo.save(shapingOf("none"), 1)).toBe(false);
    });

    test("byProject is oldest first by open time then id", async () => {
      await repo.insert(shapingOf("b", { openedAt: new Date(10) }), []);
      await repo.insert(shapingOf("a", { openedAt: new Date(10) }), []);
      await repo.insert(shapingOf("c", { openedAt: new Date(5) }), []);
      await repo.insert(shapingOf("d", { projectId: P2 }), []);
      expect((await repo.byProject(P1)).map((s) => s.id)).toEqual([id("c"), id("a"), id("b")]);
    });

    test("sources keep every version and sourcesOf returns the latest per source", async () => {
      await repo.insert(shapingOf("a"), [source(1, 12, "v1"), source(2, 15, "v1")]);
      await repo.insert(shapingOf("b"), [source(1, 12, "w1")]);
      await repo.addSources([{ ...source(3, 12, "v2"), shapingId: id("a") }]);
      expect((await repo.sources(id("a"))).map((s) => s.version)).toEqual(["v1", "v1", "v2"]);
      const latest = await repo.sourcesOf([id("a"), id("b"), id("none")]);
      expect(latest.get(id("a"))).toEqual([
        { kind: "issue", number: 12, version: "v2", title: "issue 12" },
        { kind: "issue", number: 15, version: "v1", title: "issue 15" },
      ]);
      expect(latest.get(id("b"))?.map((s) => s.version)).toEqual(["w1"]);
      expect(latest.has(id("none"))).toBe(false);
      expect((await repo.sourcesOf([])).size).toBe(0);
    });

    test("content and tags round-trip", async () => {
      await repo.insert(shapingOf("a"), [
        { ...source(1, 12, "v1"), content: "Limit requests per IP", tags: ["backend", "testing"] },
      ]);
      expect((await repo.sources(id("a")))[0]).toMatchObject({
        content: "Limit requests per IP",
        tags: ["backend", "testing"],
      });
      expect((await repo.sourcesOf([id("a")])).get(id("a"))).toEqual([
        {
          kind: "issue",
          number: 12,
          version: "v1",
          title: "issue 12",
          content: "Limit requests per IP",
          tags: ["backend", "testing"],
        },
      ]);
    });

    test("rows without content read back", async () => {
      await repo.insert(shapingOf("a"), [source(1, 12, "v1")]);
      const [read] = await repo.sources(id("a"));
      expect(read).toBeDefined();
      expect("content" in (read ?? {})).toBe(false);
      expect("tags" in (read ?? {})).toBe(false);
    });

    test("putRelated replaces a record with the same number and keeps the others", async () => {
      await repo.insert(shapingOf("a"), []);
      await repo.insert(shapingOf("b"), []);
      await repo.putRelated(id("a"), [related(7, "old"), related(3, "x")]);
      await repo.putRelated(id("a"), [related(7, "new")]);
      await repo.putRelated(id("b"), [related(7, "other")]);
      expect(await repo.related(id("a"))).toEqual([related(3, "x"), related(7, "new")]);
      const counts = await repo.relatedCounts([id("a"), id("b"), id("none")]);
      expect(counts.get(id("a"))).toBe(2);
      expect(counts.get(id("b"))).toBe(1);
      expect(counts.get(id("none")) ?? 0).toBe(0);
    });

    test("findings round-trip evidence and are counted by status", async () => {
      await repo.insert(shapingOf("a"), []);
      await repo.insert(shapingOf("b"), []);
      await repo.addFindings(
        [finding(2, "refuted"), finding(1, "confirmed"), finding(3, "confirmed")].map((f) => ({
          ...f,
          shapingId: id("a"),
        })),
      );
      await repo.addFindings([{ ...finding(1, "unclear"), shapingId: id("b") }]);
      expect(await repo.findings(id("a"))).toEqual([
        finding(1, "confirmed"),
        finding(2, "refuted"),
        finding(3, "confirmed"),
      ]);
      const counts = await repo.findingCounts([id("a"), id("b"), id("none")]);
      expect(counts.get(id("a"))).toEqual({ confirmed: 2, refuted: 1, unclear: 0 });
      expect(counts.get(id("b"))).toEqual({ confirmed: 0, refuted: 0, unclear: 1 });
      expect(counts.get(id("none")) ?? { confirmed: 0, refuted: 0, unclear: 0 }).toEqual({
        confirmed: 0,
        refuted: 0,
        unclear: 0,
      });
    });

    test("timeline keeps seq order and detail", async () => {
      await repo.insert(shapingOf("a"), []);
      const detailed: ShapingStep = { ...step("a", 2, "declined"), detail: "dup", actor: "agent" };
      await repo.appendSteps([detailed, step("a", 1, "opened")]);
      expect(await repo.timeline(id("a"))).toEqual([step("a", 1, "opened"), detailed]);
      expect(await repo.timeline(id("none"))).toEqual([]);
    });

    test("bumpVersion starts at 1 from 0 per project", async () => {
      expect(await repo.version(P1)).toBe(0);
      expect(await repo.bumpVersion(P1)).toBe(1);
      expect(await repo.bumpVersion(P1)).toBe(2);
      expect(await repo.version(P1)).toBe(2);
      expect(await repo.version(P2)).toBe(0);
    });

    test("countActive counts active Shapings of every project", async () => {
      await repo.insert(shapingOf("a", { state: ACTIVE }), []);
      await repo.insert(shapingOf("b", { projectId: P2, state: ACTIVE }), []);
      await repo.insert(shapingOf("c"), []);
      await repo.insert(
        shapingOf("d", { state: { stage: "declined", closedAt: new Date(1), reason: "r" } }),
        [],
      );
      expect(await repo.countActive()).toBe(2);
    });

    test("queuedOldestFirst orders by open time then id, across projects, with a limit", async () => {
      await repo.insert(shapingOf("c", { openedAt: new Date(20) }), []);
      await repo.insert(shapingOf("b", { openedAt: new Date(10), projectId: P2 }), []);
      await repo.insert(shapingOf("a", { openedAt: new Date(10) }), []);
      await repo.insert(shapingOf("x", { openedAt: new Date(1), state: ACTIVE }), []);
      expect((await repo.queuedOldestFirst(10)).map((s) => s.id)).toEqual([
        id("a"),
        id("b"),
        id("c"),
      ]);
      expect((await repo.queuedOldestFirst(2)).map((s) => s.id)).toEqual([id("a"), id("b")]);
      expect(await repo.queuedOldestFirst(0)).toEqual([]);
    });

    test("approvedBriefs returns approved Shapings with a brief of the project, oldest first", async () => {
      const approvedState = (n: number): Shaping["state"] => ({
        stage: "approved",
        activatedAt: new Date(2000),
        closedAt: new Date(3000),
        outcome: {
          created: [{ id: idOf("change", `c${n}`), name: "rate-limit", index: 0 }],
          amended: [],
        },
      });
      await repo.insert(
        shapingOf("b", { openedAt: new Date(20), brief: BRIEF, state: approvedState(2) }),
        [],
      );
      await repo.insert(
        shapingOf("a", { openedAt: new Date(10), brief: BRIEF, state: approvedState(1) }),
        [],
      );
      await repo.insert(shapingOf("nobrief", { state: approvedState(3) }), []);
      await repo.insert(
        shapingOf("other", { projectId: P2, brief: BRIEF, state: approvedState(4) }),
        [],
      );
      await repo.insert(shapingOf("active", { brief: BRIEF, state: ACTIVE }), []);
      await repo.insert(shapingOf("queued", { brief: BRIEF }), []);
      await repo.insert(
        shapingOf("declined", {
          brief: BRIEF,
          state: { stage: "declined", closedAt: new Date(3000), reason: "no" },
        }),
        [],
      );
      expect(await repo.approvedBriefs(P1)).toEqual([
        {
          id: id("a"),
          brief: BRIEF,
          outcome: {
            created: [{ id: idOf("change", "c1"), name: "rate-limit", index: 0 }],
            amended: [],
          },
        },
        {
          id: id("b"),
          brief: BRIEF,
          outcome: {
            created: [{ id: idOf("change", "c2"), name: "rate-limit", index: 0 }],
            amended: [],
          },
        },
      ]);
    });
  });
}
