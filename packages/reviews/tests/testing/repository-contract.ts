import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { Disposition } from "../../src/domain/finding.ts";
import { serializeSubjectKey, subjectKeyOf } from "../../src/domain/round.ts";
import type { ReviewRepository } from "../../src/server/ports.ts";
import { CHANGE, PROJECT, findingOf, roundOf } from "./builders.ts";

type Setup = () => Promise<{ repo: ReviewRepository; dispose: () => Promise<void> }>;

const at = "2026-12-17T00:00:00.000Z";
const base = { reason: "because", by: "agent" as const, at };
const REQ = idOf("request", "req-1");
const OTHER_CHANGE = idOf("change", "chg-2");

export function describeReviewRepositoryContract(label: string, setup: Setup): void {
  describe(`review repository contract: ${label}`, () => {
    let repo: ReviewRepository;
    let dispose: () => Promise<void>;
    beforeEach(async () => {
      ({ repo, dispose } = await setup());
    });
    afterEach(async () => {
      await dispose();
    });

    test("a round is stored and read back, and an unknown id is undefined", async () => {
      const round = roundOf("r1", {
        persona: "security",
        subject: { kind: "unit", unitId: idOf("unit", "u1") },
        summary: "ok",
        completedAt: new Date(2_000),
        state: "completed",
        advisory: true,
      });
      await repo.insertRound(round);
      expect(await repo.getRound(round.id)).toEqual(round);
      expect(await repo.getRound(idOf("review", "nope"))).toBeUndefined();
    });

    test("a cancelled round reads back with its summary and end time", async () => {
      const round = roundOf("r1", {
        state: "cancelled",
        summary: "the reviewer stopped",
        completedAt: new Date(3_000),
      });
      await repo.insertRound(round);
      expect(await repo.getRound(round.id)).toEqual(round);
    });

    test("updateRound replaces the stored round", async () => {
      const round = roundOf("r1");
      await repo.insertRound(round);
      const done = { ...round, state: "completed" as const, completedAt: new Date(5_000) };
      await repo.updateRound(done);
      expect(await repo.getRound(round.id)).toEqual(done);
    });

    test("roundsOfChange lists the rounds of one change in opening order", async () => {
      await repo.insertRound(roundOf("r1"));
      await repo.insertRound(roundOf("r2", { number: 2, openedAt: new Date(2_000) }));
      await repo.insertRound(roundOf("r3", { changeId: OTHER_CHANGE }));
      const ids = (await repo.roundsOfChange(CHANGE)).map((r) => r.id);
      expect(ids).toEqual([idOf("review", "r1"), idOf("review", "r2")]);
    });

    test("roundsOfChange breaks opening-time ties by number then id", async () => {
      await repo.insertRound(roundOf("rb", { number: 2 }));
      await repo.insertRound(roundOf("rc", { number: 1 }));
      await repo.insertRound(roundOf("ra", { number: 2 }));
      const ids = (await repo.roundsOfChange(CHANGE)).map((r) => r.id);
      expect(ids).toEqual([idOf("review", "rc"), idOf("review", "ra"), idOf("review", "rb")]);
    });

    test("updateRound and updateFinding of a missing row store nothing", async () => {
      const round = roundOf("ghost");
      await repo.updateRound(round);
      await repo.updateFinding(findingOf("ghost", round));
      expect(await repo.getRound(round.id)).toBeUndefined();
      expect(await repo.getFinding(idOf("finding", "ghost"))).toBeUndefined();
    });

    test("roundsOfSubject spans iterations and separates units and personas", async () => {
      const unit = { kind: "unit" as const, unitId: idOf("unit", "u1") };
      const r1 = roundOf("r1", { number: 1, iteration: 1 });
      const r2 = roundOf("r2", { number: 2, iteration: 2 });
      await repo.insertRound(r2);
      await repo.insertRound(r1);
      await repo.insertRound(roundOf("r3", { subject: unit }));
      await repo.insertRound(roundOf("r4", { persona: "security" }));
      const found = await repo.roundsOfSubject(subjectKeyOf(r1));
      expect(found.map((r) => r.id)).toEqual([r1.id, r2.id]);
      const ofUnit = await repo.roundsOfSubject({
        changeId: CHANGE,
        phaseId: "review",
        unitId: unit.unitId,
      });
      expect(ofUnit.map((r) => r.id)).toEqual([idOf("review", "r3")]);
      const ofPersona = await repo.roundsOfSubject({
        changeId: CHANGE,
        phaseId: "review",
        persona: "security",
      });
      expect(ofPersona.map((r) => r.id)).toEqual([idOf("review", "r4")]);
    });

    test("findings round-trip every JSON field and update", async () => {
      const round = roundOf("r1");
      await repo.insertRound(round);
      const f = findingOf("f1", round, {
        location: { kind: "reference", ref: "doc:spec", version: 2 },
        route: { kind: "reopen-unit", unitId: idOf("unit", "u1") },
        itemVersion: 4,
        verdicts: [
          { verdict: "refuted", reason: "no", sessionId: idOf("session", "s2"), at },
          { verdict: "unclear", reason: "no access", sessionId: idOf("session", "s3"), at },
        ],
        rebuttals: [{ evidence: "see test", at }],
        decisions: [
          {
            n: 1,
            requestId: REQ,
            reason: "scope",
            changeName: "x",
            shapingTitle: "y",
            state: { answered: "skip", notes: "n" },
          },
        ],
        choice: "skip",
        disposition: { ...base, kind: "fixed", evidence: { commit: "deadbeef" } },
      });
      await repo.insertFindings([f, findingOf("f2", round)]);
      expect(await repo.getFinding(f.id)).toEqual(f);
      expect(await repo.getFinding(idOf("finding", "nope"))).toBeUndefined();
      const updated = { ...f, title: "renamed", itemVersion: 5, rebuttals: [] };
      await repo.updateFinding(updated);
      expect(await repo.getFinding(f.id)).toEqual(updated);
      const all = await repo.findingsOfChange(CHANGE);
      expect(all.map((x) => x.id)).toEqual([f.id, idOf("finding", "f2")]);
    });

    test("itemVersion starts at 1 and is stored as given", async () => {
      const round = roundOf("r1");
      await repo.insertRound(round);
      await repo.insertFindings([
        findingOf("f1", round),
        findingOf("f2", round, { itemVersion: 7 }),
      ]);
      expect((await repo.getFinding(idOf("finding", "f1")))?.itemVersion).toBe(1);
      expect((await repo.getFinding(idOf("finding", "f2")))?.itemVersion).toBe(7);
    });

    test("findingsOfRounds reads several rounds and an empty list gives none", async () => {
      const r1 = roundOf("r1");
      const r2 = roundOf("r2", { number: 2 });
      const r3 = roundOf("r3", { number: 3 });
      await repo.insertRound(r1);
      await repo.insertRound(r2);
      await repo.insertRound(r3);
      await repo.insertFindings([findingOf("f1", r1), findingOf("f2", r2), findingOf("f3", r3)]);
      const found = await repo.findingsOfRounds([r1.id, r3.id]);
      expect(found.map((f) => f.id)).toEqual([idOf("finding", "f1"), idOf("finding", "f3")]);
      expect(await repo.findingsOfRounds([])).toEqual([]);
    });

    const dispositions: Record<string, Disposition> = {
      moved: { ...base, kind: "moved-to-change", changeId: OTHER_CHANGE },
      created: { ...base, kind: "new-change", changeId: OTHER_CHANGE },
      shaping: { ...base, kind: "needs-shaping", shapingId: idOf("shaping", "sh-1") },
      fixed: { ...base, kind: "fixed", evidence: { commit: "abc" } },
      rejected: { ...base, kind: "rejected" },
    };

    async function seedDispositions() {
      const round = roundOf("r1");
      await repo.insertRound(round);
      await repo.insertFindings(
        Object.entries(dispositions).map(([name, disposition]) =>
          findingOf(name, round, { disposition }),
        ),
      );
      await repo.insertFindings([findingOf("open", round)]);
    }

    test("handedOff returns only moved-to-change, new-change and needs-shaping", async () => {
      await seedDispositions();
      const ids = (await repo.handedOff(PROJECT)).map((f) => f.id).toSorted();
      expect(ids).toEqual(
        ["finding-created", "finding-moved", "finding-shaping"]
          .map((x) => idOf("finding", x.slice(8)))
          .toSorted(),
      );
      expect(await repo.handedOff(idOf("project", "other"))).toEqual([]);
    });

    test("incoming returns moved-to-change and new-change targeting the change", async () => {
      await seedDispositions();
      const ids = (await repo.incoming(OTHER_CHANGE)).map((f) => f.id).toSorted();
      expect(ids).toEqual([idOf("finding", "created"), idOf("finding", "moved")]);
      expect(await repo.incoming(CHANGE)).toEqual([]);
    });

    test("withPendingDecision and findingByDecisionRequest find the open decision", async () => {
      const round = roundOf("r1");
      await repo.insertRound(round);
      const pending = findingOf("f1", round, {
        decisions: [
          {
            n: 1,
            requestId: REQ,
            reason: "r",
            changeName: "c",
            shapingTitle: "t",
            state: "pending",
          },
        ],
      });
      const answered = findingOf("f2", round, {
        decisions: [
          {
            n: 1,
            requestId: idOf("request", "req-2"),
            reason: "r",
            changeName: "c",
            shapingTitle: "t",
            state: { answered: "new-change" },
          },
        ],
      });
      const quoted = findingOf("f4", round, {
        decisions: [
          {
            n: 1,
            requestId: idOf("request", "req-4"),
            reason: 'say "state":"pending" here',
            changeName: "c",
            shapingTitle: "t",
            state: "withdrawn",
          },
        ],
      });
      await repo.insertFindings([pending, answered, findingOf("f3", round), quoted]);
      expect((await repo.withPendingDecision()).map((f) => f.id)).toEqual([pending.id]);
      expect((await repo.findingByDecisionRequest(REQ))?.id).toBe(pending.id);
      expect((await repo.findingByDecisionRequest(idOf("request", "req-2")))?.id).toBe(answered.id);
      expect(await repo.findingByDecisionRequest(idOf("request", "none"))).toBeUndefined();
    });

    test("budget and saveBudget round-trip and overwrite", async () => {
      const key = serializeSubjectKey({ changeId: CHANGE, phaseId: "review" });
      expect(key).toBe("chg-1/review/-/-");
      expect(await repo.budget(key)).toBeUndefined();
      await repo.saveBudget(key, { budgetFrom: 1, attempt: 1 });
      expect(await repo.budget(key)).toEqual({ budgetFrom: 1, attempt: 1 });
      await repo.saveBudget(key, { budgetFrom: 4, attempt: 2, stuckRequestId: REQ });
      expect(await repo.budget(key)).toEqual({ budgetFrom: 4, attempt: 2, stuckRequestId: REQ });
    });

    test("bumpVersion increments from 1 and version reads it", async () => {
      expect(await repo.version(CHANGE)).toBe(0);
      expect(await repo.bumpVersion(CHANGE)).toBe(1);
      expect(await repo.bumpVersion(CHANGE)).toBe(2);
      expect(await repo.version(CHANGE)).toBe(2);
      expect(await repo.version(OTHER_CHANGE)).toBe(0);
    });
  });
}
