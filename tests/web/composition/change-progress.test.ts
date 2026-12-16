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

function build(attempts: AttemptFact[], reviews: ReviewFact[] = []) {
  const queries: { from: Date; to: Date; changeId?: ChangeId }[] = [];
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
      list: async (q): Promise<Facts> => {
        queries.push(q);
        const inWindow = <T extends { at: Date }>(rows: T[], changeId: ChangeId | undefined) =>
          rows.filter(
            (r) =>
              r.at >= q.from &&
              r.at < q.to &&
              (q.changeId === undefined ||
                (r as unknown as { changeId: ChangeId }).changeId === changeId),
          );
        return {
          changes: [],
          requests: [],
          decisions: [],
          attempts: inWindow(attempts, q.changeId),
          reviews: inWindow(reviews, q.changeId),
        };
      },
    },
    clock: { now: () => NOW },
  });
  return { progress, queries };
}

describe("changeProgressOf", () => {
  test("phase is the kind of a started change, undefined otherwise", async () => {
    const { progress } = build([]);
    expect(await progress.phase(A)).toBe("build");
    expect(await progress.phase(B)).toBeUndefined();
    expect(await progress.phase(idOf("change", "c-x"))).toBeUndefined();
  });

  test("outcomes are the change's attempts and reviews since the instant", async () => {
    const { progress, queries } = build(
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
    expect(queries[0]?.changeId).toBe(A);
    expect(queries[0]?.from).toEqual(at(5));
    expect(queries[0]?.to.getTime()).toBe(NOW.getTime() + 1);
  });

  test("outcomes keep the latest limit and mark the cut", async () => {
    const attempts = Array.from({ length: 25 }, (_, i) => attempt(A, i + 1, i));
    const got = await build(attempts).progress.outcomes(A, at(-1), 20);
    expect(got.truncated).toBe(true);
    expect(got.events).toHaveLength(20);
    expect(got.events[0]).toMatchObject({ round: 6 });
    expect(got.events[19]).toMatchObject({ round: 25 });
  });
});
