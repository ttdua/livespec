import { describe, expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import type { FactRepository } from "@livespec/usage";
import { changeProgressOf } from "../../../apps/web/src/lib/server/composition/change-progress.ts";

type Facts = Awaited<ReturnType<FactRepository["list"]>>;
type AttemptFact = Facts["attempts"][number];
type ReviewFact = Facts["reviews"][number];

const A = idOf("change", "c-a");
const B = idOf("change", "c-b");
const NOW = new Date("2026-01-01T12:00:00Z");
const at = (min: number) => new Date(NOW.getTime() - 3_600_000 + min * 60_000);

const attempt = (changeId: ChangeId, n: number, min: number): AttemptFact => ({
  eventId: idOf("event", `a-${changeId}-${n}`),
  projectId: idOf("project", "p"),
  changeId,
  unitId: idOf("unit", "u"),
  round: n,
  outcome: n % 2 === 0 ? "green" : "red",
  at: at(min),
});
const review = (changeId: ChangeId, n: number, min: number): ReviewFact => ({
  eventId: idOf("event", `r-${changeId}-${n}`),
  projectId: idOf("project", "p"),
  changeId,
  phaseKind: "build",
  round: n,
  findings: 3,
  at: at(min),
});

/** Only `state` is read by the adapter. */
const changeWith = (state: unknown): never => Object.assign({}, { state }) as never;

function build(
  attempts: AttemptFact[],
  reviews: ReviewFact[] = [],
  cutBy?: "attempts" | "reviews",
) {
  const calls: { changeId: ChangeId; since: Date; limit: number }[] = [];
  const pick = <T extends { at: Date; changeId: ChangeId }>(
    rows: T[],
    changeId: ChangeId,
    since: Date,
    limit: number,
  ) => {
    const kept = rows.filter((r) => r.changeId === changeId && r.at >= since);
    return { rows: kept.slice(-limit), truncated: kept.length > limit };
  };
  const progress = changeProgressOf({
    changes: {
      get: async (id) =>
        id === A
          ? changeWith({ stage: "started", phase: { kind: "build" } })
          : id === B
            ? changeWith({ stage: "not-started" })
            : undefined,
    },
    facts: {
      attemptsOfChange: async (changeId, since, limit) => {
        calls.push({ changeId, since, limit });
        const got = pick(attempts, changeId, since, limit);
        return { attempts: got.rows, truncated: got.truncated || cutBy === "attempts" };
      },
      reviewsOfChange: async (changeId, since, limit) => {
        const got = pick(reviews, changeId, since, limit);
        return { reviews: got.rows, truncated: got.truncated || cutBy === "reviews" };
      },
    },
  });
  return { progress, calls };
}

describe("changeProgressOf", () => {
  test("phase is the kind of a started change, undefined otherwise", async () => {
    const { progress } = build([]);
    expect(await progress.phase(A)).toBe("build");
    expect(await progress.phase(B)).toBeUndefined();
    expect(await progress.phase(idOf("change", "c-x"))).toBeUndefined();
  });

  test("outcomes are the change's attempts and reviews since the instant", async () => {
    const { progress, calls } = build(
      [attempt(A, 1, 10), attempt(A, 2, 20), attempt(A, 3, 1), attempt(B, 1, 15)],
      [review(A, 1, 30), review(B, 1, 31)],
    );
    const got = await progress.outcomes(A, at(5), 20);
    expect(got.truncated).toBe(false);
    expect(got.events).toEqual([
      { at: at(10), type: "attempt", round: 1, outcome: "red" },
      { at: at(20), type: "attempt", round: 2, outcome: "green" },
      { at: at(30), type: "review", round: 1, findings: 3 },
    ]);
    expect(calls).toEqual([{ changeId: A, since: at(5), limit: 20 }]);
  });

  test("outcomes keep the latest limit and mark the cut", async () => {
    const attempts = Array.from({ length: 25 }, (_, i) => attempt(A, i + 1, i));
    const got = await build(attempts).progress.outcomes(A, at(-1), 20);
    expect(got.truncated).toBe(true);
    expect(got.events).toHaveLength(20);
    expect(got.events[0]).toMatchObject({ round: 6 });
    expect(got.events[19]).toMatchObject({ round: 25 });
  });

  test("outcomes are truncated when either read was cut", async () => {
    const got = await build([attempt(A, 1, 1)], [review(A, 1, 2)], "reviews").progress.outcomes(
      A,
      at(-1),
      20,
    );
    expect(got.truncated).toBe(true);
    expect(got.events).toHaveLength(2);
  });
});
