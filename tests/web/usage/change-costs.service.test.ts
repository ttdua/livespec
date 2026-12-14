import { expect, test } from "bun:test";
import { domainError, err, idOf, ok, ZERO_USAGE, type Result } from "@livespec/contracts";
import type { CostsQuery, UsageReports, UsageRow } from "@livespec/usage";
import { changeCosts } from "../../../apps/web/src/lib/features/usage/server/change-costs.service.ts";

const must = <T>(r: Result<T, unknown>): T => {
  if (!r.ok) throw new Error("expected ok");
  return r.value;
};

const now = new Date("2026-12-14T00:00:00Z");

const row = (key: string, nano: number): UsageRow => ({
  key,
  cost: { status: "priced", nanoUsd: nano },
  tokens: { ...ZERO_USAGE, output: 10 },
  records: 2,
  cacheHitRate: 0.5,
});

function fakeCosts(rowsByProject: Record<string, UsageRow[]>) {
  const calls: CostsQuery[] = [];
  const reports: Pick<UsageReports, "costs"> = {
    costs: async (q) => {
      calls.push(q);
      const rows = rowsByProject[q.projectId ?? ""] ?? [];
      return ok({
        rows,
        total: { cost: { status: "priced", nanoUsd: 0 }, tokens: ZERO_USAGE, records: 0 },
      });
    },
  };
  return { reports, calls };
}

test("one service call per project", async () => {
  const { reports, calls } = fakeCosts({});
  const refs = [
    ...Array.from({ length: 20 }, (_, i) => ({ projectId: "p1", changeId: `c${i}` })),
    ...Array.from({ length: 3 }, (_, i) => ({ projectId: "p2", changeId: `d${i}` })),
  ];
  must(await changeCosts(reports, refs, now));
  expect(calls).toHaveLength(2);
  expect(calls[0]).toEqual({
    groupBy: "change",
    projectId: idOf("project", "p1"),
    from: new Date(0),
    to: new Date(now.getTime() + 1),
  });
});

test("present change returns its row; absent one is zero without usage", async () => {
  const { reports } = fakeCosts({ p1: [row("c1", 500)] });
  const lookup = must(
    await changeCosts(
      reports,
      [
        { projectId: "p1", changeId: "c1" },
        { projectId: "p1", changeId: "c2" },
      ],
      now,
    ),
  );
  expect(lookup({ projectId: "p1", changeId: "c1" })).toEqual({
    status: "ok",
    changeId: "c1",
    cost: { status: "priced", nanoUsd: 500 },
    tokens: { ...ZERO_USAGE, output: 10 },
    records: 2,
    cacheHitRate: 0.5,
  });
  const empty = lookup({ projectId: "p1", changeId: "c2" });
  expect(empty).toEqual({
    status: "ok",
    changeId: "c2",
    cost: { status: "priced", nanoUsd: 0 },
    tokens: ZERO_USAGE,
    records: 0,
  });
  expect("cacheHitRate" in empty).toBe(false);
});

test("malformed ids are invalid and never reach costs", async () => {
  const { reports, calls } = fakeCosts({});
  const lookup = must(
    await changeCosts(
      reports,
      [
        { projectId: "bad id!", changeId: "c1" },
        { projectId: "p1", changeId: "bad id!" },
      ],
      now,
    ),
  );
  expect(lookup({ projectId: "bad id!", changeId: "c1" })).toEqual({ status: "invalid" });
  expect(lookup({ projectId: "p1", changeId: "bad id!" })).toEqual({ status: "invalid" });
  expect(calls).toHaveLength(0);
});

test("a failed costs call is propagated, not shown as zero", async () => {
  const reports: Pick<UsageReports, "costs"> = {
    costs: async () => err(domainError("invalid-query", "boom")),
  };
  const result = await changeCosts(reports, [{ projectId: "p1", changeId: "c1" }], now);
  expect(result.ok).toBe(false);
});
