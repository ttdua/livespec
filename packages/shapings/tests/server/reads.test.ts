import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { sqliteShapingRepositories } from "../../src/store/index.ts";
import type { ShapingRepositoryFactory } from "../../src/server/ports.ts";
import {
  P1,
  approveReview,
  codeOf,
  countingRepos,
  inReview,
  must,
  brief,
  issue,
  open,
  proposed,
  setupShapings,
  type Harness,
} from "./test-support.ts";

let h: Harness | undefined;
afterEach(async () => {
  await h?.dispose();
  h = undefined;
});

const finding = {
  claim: "c",
  status: "confirmed",
  evidence: [{ kind: "file", path: "a.ts", line: 1 }],
};

describe("Shaping list read", () => {
  test("One call, every status", async () => {
    const counting = countingRepos();
    const hh = (h = await setupShapings({ limit: 50, repos: counting.repos }));
    await open(hh);
    const measure = async () => {
      const calls = hh.signals.calls;
      const before = counting.count();
      const rows = await hh.service.listShapings(P1);
      return { rows, queries: counting.count() - before, signalCalls: hh.signals.calls - calls };
    };
    const one = await measure();
    for (let n = 1; n < 20; n++) await open(hh, { title: `S${n}` });
    const twenty = await measure();
    expect(one.rows).toHaveLength(1);
    expect(twenty.rows).toHaveLength(20);
    expect(twenty.queries).toBe(one.queries);
    expect([one.signalCalls, twenty.signalCalls]).toEqual([1, 1]);
    expect(twenty.rows.every((r) => !("brief" in r))).toBe(true);
  });

  test("the list leaves content out", async () => {
    const hh = (h = await setupShapings({ limit: 5 }));
    await open(hh, { sources: [{ ...issue(12), content: "secret text", tags: ["backend"] }] });
    const [row] = await hh.service.listShapings(P1);
    const source = row?.sources[0];
    expect(source).toEqual({
      kind: "issue",
      number: 12,
      version: "v1",
      title: "Issue 12",
      tags: ["backend"],
    });
    if (source?.kind === "issue") expect(source.number).toBe(12);
  });

  test("Each status from its facts", async () => {
    const hh = (h = await setupShapings({ limit: 6 }));
    const investigating = await open(hh, { title: "a" });
    const discussing = await open(hh, { title: "b" });
    must(await hh.service.recordFindings(discussing.id, [finding], "agent"));
    const asking = await open(hh, { title: "c" });
    hh.signals.set(P1, [asking.id]);
    const review = await inReview(hh, undefined, { title: "d" });
    const approved = await inReview(hh, undefined, { title: "e" });
    must(await approveReview(hh.deps, approved.id));
    const declined = await open(hh, { title: "f" });
    must(await hh.service.decline(declined.id, "no", "user"));
    hh.limit.set(1);
    const queued = await open(hh, { title: "g" });
    const status = new Map((await hh.service.listShapings(P1)).map((r) => [r.id, r.status]));
    expect(
      [investigating, discussing, asking, review, approved, declined, queued].map((s) =>
        status.get(s.id),
      ),
    ).toEqual([
      "investigating",
      "discussing",
      "waiting-for-you",
      "waiting-for-you",
      "approved",
      "declined",
      "queued",
    ]);
  });

  test("rows carry counts, latest sources and are ordered; unknown project is empty", async () => {
    const hh = (h = await setupShapings());
    const s = await open(hh);
    hh.clock.advance(1000);
    const t = await open(hh, { title: "later" });
    must(
      await hh.service.recordFindings(s.id, [finding, { ...finding, status: "unclear" }], "agent"),
    );
    must(
      await hh.service.recordRelatedIssues(
        s.id,
        [{ number: 9, title: "t", state: "open", reason: "r" }],
        "agent",
      ),
    );
    must(
      await hh.service.addSources(
        s.id,
        [{ kind: "issue", number: 12, version: "v2", title: "Issue 12" }],
        "agent",
      ),
    );
    const rows = await hh.service.listShapings(P1);
    expect(rows.map((r) => r.id)).toEqual([s.id, t.id]);
    expect(rows[0]).toMatchObject({
      relatedCount: 1,
      findingCounts: { confirmed: 1, refuted: 0, unclear: 1 },
    });
    expect(rows[0]?.sources.map((x) => x.version)).toEqual(["v2"]);
    expect(await hh.service.listShapings(idOf("project", "none"))).toEqual([]);
  });
});

describe("get and timeline", () => {
  test("get returns the detail with brief and status", async () => {
    const hh = (h = await setupShapings());
    const s = await inReview(hh);
    const detail = must(await hh.service.get(s.id));
    expect(detail.brief?.changes).toHaveLength(1);
    expect(detail.status).toBe("waiting-for-you");
    expect(codeOf(await hh.service.get(idOf("shaping", "nope")))).toBe("shaping-not-found");
  });

  test("get returns the reference version", async () => {
    const hh = (h = await setupShapings());
    const s = await open(hh);
    const read = async () => must(await hh.service.get(s.id));
    expect((await read()).referenceVersion).toBe(1);
    must(await hh.service.recordFindings(s.id, [finding], "agent"));
    const found = await read();
    expect(found.referenceVersion).toBe(2);
    must(await hh.service.recordProgress(s.id, "surveyed the rate limiter", "agent"));
    const progressed = await read();
    expect(progressed.referenceVersion).toBe(2);
    expect(progressed.version).toBeGreaterThan(found.version);
  });

  test("get reads the timeline before the data, so the version is never newer", async () => {
    const events: string[] = [];
    const repos: ShapingRepositoryFactory = (db) => {
      const real = sqliteShapingRepositories(db);
      return {
        ...real,
        timeline: async (id) => {
          const steps = await real.timeline(id);
          events.push("timeline");
          return steps;
        },
        sourcesOf: (ids) => {
          events.push("sourcesOf");
          return real.sourcesOf(ids);
        },
        related: (id) => {
          events.push("related");
          return real.related(id);
        },
        findings: (id) => {
          events.push("findings");
          return real.findings(id);
        },
      };
    };
    const hh = (h = await setupShapings({ repos }));
    const s = await open(hh);
    events.length = 0;
    must(await hh.service.get(s.id));
    const timeline = events.indexOf("timeline");
    expect(timeline).not.toBe(-1);
    for (const data of ["sourcesOf", "related", "findings"]) {
      expect(events).toContain(data);
      expect(events.indexOf(data)).toBeGreaterThan(timeline);
    }
  });

  test("sources returns every version with its number", async () => {
    const counting = countingRepos();
    const hh = (h = await setupShapings({ repos: counting.repos }));
    const extras = { content: "Limit requests per IP", tags: ["backend"] };
    const s = await open(hh, {
      sources: [
        { ...issue(12), ...extras },
        { kind: "message", messageId: "m-7", version: "1" },
      ],
    });
    must(await hh.service.addSources(s.id, [issue(12, "v2")], "agent"));
    const before = counting.count();
    const stored = await hh.service.sources(s.id);
    expect(counting.count() - before).toBe(1);
    expect(stored).toMatchObject([
      { seq: 1, kind: "issue", number: 12, version: "v1", ...extras },
      { seq: 2, kind: "message", messageId: "m-7" },
      { seq: 3, kind: "issue", number: 12, version: "v2" },
    ]);
    expect(hh.tracer.spans.at(-1)).toEqual({
      name: "shapings.sources",
      attributes: { "shaping.id": s.id },
    });
    expect(await hh.service.sources(idOf("shaping", "nope"))).toEqual([]);
  });

  test("timeline is in order", async () => {
    const hh = (h = await setupShapings());
    const s = await inReview(hh);
    expect((await hh.service.timeline(s.id)).map((x) => x.seq)).toEqual([1, 2, 3]);
  });
});

describe("Change issues read", () => {
  const approve = async (
    hh: Harness,
    b: Record<string, unknown>,
    title: string,
    numbers: number[] = [12],
  ) => {
    const s = await inReview(hh, b, { title, sources: numbers.map((n) => issue(n)) });
    const approved = must(await approveReview(hh.deps, s.id));
    if (approved.state.stage !== "approved") throw new Error("expected approved");
    return approved.state.outcome;
  };

  test("Change issues read / Created and amended changes carry their issues", async () => {
    const hh = (h = await setupShapings({ limit: 10 }));
    await hh.changes.seed(hh.store.db, {
      projectId: P1,
      id: idOf("change", "c-1"),
      name: "add-login",
      stage: "not-started",
    });
    const outcome = await approve(
      hh,
      brief({
        changes: [proposed("rate-limit", { covers: [12, 9] })],
        amendments: [{ changeId: "c-1", note: "n", covers: [10] }],
      }),
      "a",
      [9, 10, 12],
    );
    const created = outcome.created[0]?.id;
    expect(created).toBeDefined();
    const issues = await hh.service.changeIssues(P1);
    expect(issues.get(created!)).toEqual([9, 12]);
    expect(issues.get(idOf("change", "c-1"))).toEqual([10]);
  });

  test("Change issues read / Two Shapings cover one change", async () => {
    const hh = (h = await setupShapings({ limit: 10 }));
    const first = await approve(hh, brief(), "a");
    const id = first.created[0]!.id;
    await approve(
      hh,
      brief({
        changes: [],
        amendments: [{ changeId: id, note: "n", covers: [12, 14] }],
      }),
      "b",
      [12, 14],
    );
    expect((await hh.service.changeIssues(P1)).get(id)).toEqual([12, 14]);
  });

  test("Change issues read / Open and declined Shapings do not count", async () => {
    const hh = (h = await setupShapings({ limit: 10 }));
    await inReview(hh, brief({ changes: [proposed("audit-log", { covers: [20] })] }), {
      title: "open",
      sources: [issue(20)],
    });
    const declined = await inReview(hh, undefined, { title: "gone" });
    must(await hh.service.decline(declined.id, "no", "user"));
    expect((await hh.service.changeIssues(P1)).size).toBe(0);
  });

  test("Change issues read / Refused approval records no change issues", async () => {
    const hh = (h = await setupShapings({ limit: 10 }));
    const s = await inReview(hh, brief({ changes: [proposed("rate-limit", { covers: [12] })] }), {
      title: "a",
      sources: [issue(12)],
    });
    hh.changes.refuseOn(0, "invalid-change");
    const refused = await approveReview(hh.deps, s.id);
    expect(refused.ok ? undefined : refused.error.code).toBe("change-refused");
    expect((await hh.service.changeIssues(P1)).size).toBe(0);
  });

  test("Change issues read / Read does not parse briefs", async () => {
    const hh = (h = await setupShapings({ limit: 10 }));
    const s = await inReview(hh, brief({ changes: [proposed("rate-limit", { covers: [12] })] }), {
      title: "a",
      sources: [issue(12)],
    });
    const approved = must(await approveReview(hh.deps, s.id));
    if (approved.state.stage !== "approved") throw new Error("expected approved");
    const created = approved.state.outcome.created[0]!.id;
    await hh.store.db.updateTable("shaping").set({ brief: "{" }).where("id", "=", s.id).execute();
    expect((await hh.service.changeIssues(P1)).get(created)).toEqual([12]);
  });

  test("Change issues read / Fixed number of queries", async () => {
    const counting = countingRepos();
    const hh = (h = await setupShapings({ limit: 50, repos: counting.repos }));
    const measure = async () => {
      const before = counting.count();
      await hh.service.changeIssues(P1);
      return counting.count() - before;
    };
    await approve(hh, brief(), "s0");
    const one = await measure();
    for (let n = 1; n < 20; n++) {
      await approve(hh, brief({ changes: [proposed(`c-${n}`, { covers: [n] })] }), `s${n}`, [n]);
    }
    expect(await measure()).toBe(one);
    expect(one).toBe(1);
  });
});
