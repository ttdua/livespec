import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import type { FindingId, RequestId } from "@livespec/contracts";
import {
  RequestsToken,
  ReviewsToken,
  UnitsToken,
  UserAnswersToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { whileInsertFails } from "./support/failing-insert.ts";
import { buildWorld, startAndCommit, type Planned } from "./support/units-world.ts";

/** Reviews is not subscribed to request events in this world: an answer stays unrecorded. */
const world = () => buildWorld({ loops: { review_rounds: 1 } });

const FINDING = {
  severity: "major",
  category: "defect",
  title: "Missing index",
  location: { kind: "file", path: "src/other.ts", line: 1 },
  evidence: "scan on every request",
  fix: "add an index",
};

const DECISION = {
  reason: "Out of this change's scope",
  changeName: "db-index",
  shapingTitle: "Index strategy",
  consequences: {
    "fix-here": "fixed in this change",
    "new-change": "a new change fixes it",
    shaping: "a Shaping decides",
    skip: "nothing is done",
  },
};

const waitingOf = ({ w }: Planned) => w.app.resolve(RequestsToken).listWaiting(w.projectId);

const findingsOf = async ({ w, changeId }: Planned) =>
  (await w.app.resolve(ReviewsToken).listFindings(changeId)).flatMap((r) => r.findings);

/** The review budget of every subject, read on a connection of its own. */
function budgetsOf({ w }: Planned) {
  using db = new Database(w.storePath);
  return db.query("select * from review_budget order by subject_key").all();
}

/** The waiting requests, findings and review budgets. */
async function stored(p: Planned) {
  return { waiting: await waitingOf(p), findings: await findingsOf(p), budgets: budgetsOf(p) };
}

const openRound = ({ w, changeId }: Planned) =>
  w.app
    .resolve(ReviewsToken)
    .openRound({ changeId, subject: { kind: "change" }, reviewerSession: "reviewer-1" });

async function openedRound(p: Planned) {
  const round = await openRound(p);
  if (!round.ok) throw new Error(round.error.code);
  return round.value;
}

async function completeRound(p: Planned): Promise<void> {
  const round = await openedRound(p);
  const done = await p.w.app.resolve(ReviewsToken).completeReview(round.id);
  if (!done.ok) throw new Error(done.error.code);
}

async function submitFinding(p: Planned): Promise<FindingId> {
  const reviews = p.w.app.resolve(ReviewsToken);
  const round = await openedRound(p);
  const submitted = await reviews.submitFindings(round.id, [FINDING]);
  if (!submitted.ok) throw new Error(submitted.error.code);
  const [finding] = submitted.value.accepted;
  if (finding === undefined) throw new Error(JSON.stringify(submitted.value.refused));
  return finding.id;
}

const requestDecision = ({ w }: Planned, findingId: FindingId) =>
  w.app.resolve(ReviewsToken).requestFindingDecision(findingId, DECISION);

/** Finishes `form` green and returns the commit its last receipt covers. */
async function finishUnit(p: Planned): Promise<string> {
  await startAndCommit(p);
  p.w.verify.outcome = "green";
  const units = p.w.app.resolve(UnitsToken);
  const finished = await units.finish(p.unitId, {});
  if (!finished.ok) throw new Error(finished.error.code);
  const sha = (await units.listUnits(p.changeId)).units[0]?.receipts.at(-1)?.sha;
  if (sha === undefined) throw new Error("no receipt");
  return sha;
}

type PendingFix = { findingId: FindingId; requestId: RequestId; sha: string };

/** A finding with a pending decision and the green commit that fixes it. */
async function pendingFix(p: Planned): Promise<PendingFix> {
  const findingId = await submitFinding(p);
  const decided = await requestDecision(p, findingId);
  if (!decided.ok) throw new Error(decided.error.code);
  return { findingId, requestId: decided.value.requestId, sha: await finishUnit(p) };
}

const closeFixed = ({ w, changeId }: Planned, { findingId, sha }: PendingFix) =>
  w.app
    .resolve(ReviewsToken)
    .closeFindings(changeId, [{ findingId, kind: "fixed", evidence: { commit: sha } }]);

type Command = {
  name: string;
  /** The table of the command's own write and the request table it writes. */
  tables: readonly [string, string];
  /** Requests waiting before the command. */
  waiting: number;
  /** Returns the command, which asserts its success when it does not reject. */
  prepare(p: Planned): Promise<() => Promise<void>>;
};

const COMMANDS: readonly Command[] = [
  {
    name: "openRound over the cap",
    tables: ["review_budget", "request"],
    waiting: 0,
    prepare: async (p) => {
      await completeRound(p);
      return async () => {
        const refused = await openRound(p);
        const waiting = await waitingOf(p);
        expect(waiting).toHaveLength(1);
        expect(!refused.ok && refused.error.code).toBe("review-rounds-exhausted");
        expect(!refused.ok && refused.error.details?.["requestId"]).toBe(waiting[0]?.id);
      };
    },
  },
  {
    name: "requestFindingDecision",
    tables: ["review_version", "request"],
    waiting: 0,
    prepare: async (p) => {
      const findingId = await submitFinding(p);
      return async () => {
        expect((await requestDecision(p, findingId)).ok).toBe(true);
        expect(await waitingOf(p)).toHaveLength(1);
      };
    },
  },
  {
    name: "closeFindings fixed with a pending decision",
    tables: ["review_version", "request_round"],
    waiting: 1,
    prepare: async (p) => {
      const fix = await pendingFix(p);
      return async () => {
        const closed = await closeFixed(p, fix);
        expect(closed.ok && closed.value.accepted.map((f) => f.id)).toEqual([fix.findingId]);
        expect(await waitingOf(p)).toEqual([]);
      };
    },
  },
];

const ROWS = COMMANDS.flatMap((command) => command.tables.map((table) => ({ ...command, table })));

describe("review requests in the command's transaction", () => {
  test.each(ROWS)(
    "$name with a failing $table insert stores and publishes nothing",
    async ({ table, waiting, prepare }) => {
      const p = await world();
      try {
        const run = await prepare(p);
        const before = await stored(p);
        expect(before.waiting).toHaveLength(waiting);
        const published = p.w.bus.published.length;

        await expect(whileInsertFails(p.w.storePath, table, run)).rejects.toThrow("boom");

        expect(await stored(p)).toEqual(before);
        expect(p.w.bus.published.slice(published)).toEqual([]);

        await run();
      } finally {
        await p.w.dispose();
      }
    },
    10_000, // timeout: wires the whole app and drives a change to build
  );

  test("Fixed after the user answered", async () => {
    const p = await world();
    try {
      const fix = await pendingFix(p);
      const requests = p.w.app.resolve(RequestsToken);
      const view = await requests.get(fix.requestId);
      if (!view.ok) throw new Error(view.error.code);
      const answered = await p.w.app.resolve(UserAnswersToken).answer(fix.requestId, {
        optionId: "fix-here",
        contentVersion: view.value.contentVersion,
      });
      expect(answered.ok).toBe(true);
      expect((await findingsOf(p))[0]?.decisions.map((d) => d.state)).toEqual(["pending"]);

      const closed = await closeFixed(p, fix);

      expect(closed.ok && closed.value.accepted.map((f) => f.id)).toEqual([fix.findingId]);
      expect((await findingsOf(p))[0]?.disposition?.kind).toBe("fixed");
      const after = await requests.get(fix.requestId);
      expect(after.ok && after.value.state).toMatchObject({
        stage: "answered",
        answer: { optionId: "fix-here" },
      });
    } finally {
      await p.w.dispose();
    }
  }, 10_000); // timeout: wires the whole app and drives a change to build
});
