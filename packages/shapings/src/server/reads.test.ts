import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  P1,
  codeOf,
  countingRepos,
  inReview,
  must,
  open,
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

  test("Each status from its facts", async () => {
    const hh = (h = await setupShapings({ limit: 6 }));
    const investigating = await open(hh, { title: "a" });
    const discussing = await open(hh, { title: "b" });
    must(await hh.service.recordFindings(discussing.id, [finding], "agent"));
    const asking = await open(hh, { title: "c" });
    hh.signals.set(P1, [asking.id]);
    const review = await inReview(hh, undefined, { title: "d" });
    const approved = await inReview(hh, undefined, { title: "e" });
    must(await hh.service.approve(approved.id, "user"));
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

  test("timeline is in order", async () => {
    const hh = (h = await setupShapings());
    const s = await inReview(hh);
    expect((await hh.service.timeline(s.id)).map((x) => x.seq)).toEqual([1, 2, 3]);
  });
});
