import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ProjectId } from "@livespec/contracts";
import { transact } from "@livespec/store";
import { ISSUE_LINK_EFFECT, isIssueLinkPayload } from "../../src/domain/issue-links.ts";
import type { InputsUnit } from "../../src/server/deps.ts";
import { recordInUnit, redirectInUnit } from "../../src/server/routing-log.ts";
import { setupInputs, type InputsTestbed } from "../testing.ts";

let current: InputsTestbed | undefined;
const setup = async () => (current = await setupInputs());
afterEach(() => current?.dispose());

const P1 = idOf("project", "p-1");
const C1 = idOf("change", "c-1");
const C2 = idOf("change", "c-2");
const attach = (changeId: string, issues: readonly number[]) => ({
  decision: "attach",
  changeId,
  issues,
});
const raw = (routing: unknown, over: Record<string, unknown> = {}) => ({
  projectId: "p-1",
  messageId: "m-1",
  routing,
  reason: "because",
  evidence: ["quote"],
  ...over,
});

const record = async (s: InputsTestbed, routing: unknown, over: Record<string, unknown> = {}) => {
  const r = await s.routing.record(raw(routing, over));
  if (!r.ok) throw new Error(`record: ${r.error.code}`);
  return r.value;
};
const redirect = async (s: InputsTestbed, routing: unknown, keepLinks?: boolean) => {
  const r = await s.routing.redirect(
    P1,
    "m-1",
    routing,
    keepLinks === undefined ? undefined : { keepLinks },
  );
  if (!r.ok) throw new Error(`redirect: ${r.error.code}`);
  return r.value;
};
const links = (s: InputsTestbed, p: ProjectId = P1) => s.routing.changeIssues(p);

/** The link effects stored so far, in the order they were enqueued. */
async function effects(s: InputsTestbed) {
  const rows = await s.db.selectFrom("store_effects").selectAll().orderBy("id").execute();
  return rows.map((row) => {
    const payload: unknown = JSON.parse(row.payload);
    if (!isIssueLinkPayload(payload)) throw new Error(`bad payload ${row.payload}`);
    return { kind: row.kind, key: row.idempotency_key, payload };
  });
}
const payload = (changeId: typeof C1, issue: number) => ({ projectId: P1, changeId, issue });

describe("routing issue links", () => {
  test("Attach with issues stores links", async () => {
    const s = await setup();
    await record(s, attach("c-1", [12, 9]));
    expect(await links(s)).toEqual(new Map([[C1, [9, 12]]]));
  });

  test("Redirect moves the links", async () => {
    const s = await setup();
    await record(s, attach("c-1", [12, 9]));
    await redirect(s, attach("c-2", [12]));
    expect(await links(s)).toEqual(new Map([[C2, [12]]]));
  });

  test("Kept links outlive later redirects", async () => {
    const s = await setup();
    await record(s, attach("c-1", [12]));
    await redirect(s, attach("c-2", [12]), true);
    await redirect(s, { decision: "reply", issues: [12] });
    expect(await links(s)).toEqual(new Map([[C1, [12]]]));
  });

  test("a kept link survives a redirect back to its change and away again", async () => {
    const s = await setup();
    await record(s, attach("c-1", [12]));
    await redirect(s, attach("c-2", [12]), true);
    await redirect(s, attach("c-1", [12]));
    await redirect(s, { decision: "reply" });
    expect(await links(s)).toEqual(new Map([[C1, [12]]]));
  });

  test("a kept link stays when its change is redirected to other issues", async () => {
    const s = await setup();
    await record(s, attach("c-1", [12]));
    await redirect(s, attach("c-1", [9]), true);
    await redirect(s, { decision: "reply" });
    expect(await links(s)).toEqual(new Map([[C1, [12]]]));
  });

  test("a record with a repeated issue stores nothing", async () => {
    const s = await setup();
    const refused = await s.routing.record(raw(attach("c-1", [12, 12])));
    expect(!refused.ok && refused.error.code).toBe("invalid-routing");
    const stored = await s.routing.get(P1, "m-1");
    expect(!stored.ok && stored.error.code).toBe("routing-not-found");
    expect(await links(s)).toEqual(new Map());
    expect(await effects(s)).toEqual([]);
  });

  test("invalid issues are refused before the missing record is noticed", async () => {
    const s = await setup();
    const refused = await s.routing.redirect(P1, "m-9", attach("c-1", [0]));
    expect(!refused.ok && refused.error.code).toBe("invalid-routing");
  });

  test("Other decisions link nothing", async () => {
    const s = await setup();
    const stored = await record(s, { decision: "reply", issues: [12] }, { messageId: "m-2" });
    expect(stored.current).toEqual({ decision: "reply", issues: [12] });
    expect(await links(s)).toEqual(new Map());
    expect(await effects(s)).toEqual([]);
  });

  test("Rolled back routing leaves no link", async () => {
    const s = await setup();
    const boom = new Error("rolled back");
    const run = transact(s.db, s.clock, async (unit: InputsUnit) => {
      await recordInUnit(s.deps, unit, raw(attach("c-1", [12])));
      throw boom;
    });
    await expect(run).rejects.toBe(boom);
    expect(await links(s)).toEqual(new Map());
    expect(await effects(s)).toEqual([]);
  });

  test("a committed unit redirect keeps the links when asked", async () => {
    const s = await setup();
    await record(s, attach("c-1", [12]));
    await transact(s.db, s.clock, (unit: InputsUnit) =>
      redirectInUnit(s.deps, unit, P1, "m-1", { decision: "reply" }, { keepLinks: true }),
    );
    expect(await links(s)).toEqual(new Map([[C1, [12]]]));
  });

  test("a second record changes no link", async () => {
    const s = await setup();
    await record(s, attach("c-1", [12]));
    await s.routing.record(raw(attach("c-2", [9])));
    expect(await links(s)).toEqual(new Map([[C1, [12]]]));
    expect(await effects(s)).toHaveLength(1);
  });
});

describe("routing issue link effects", () => {
  test("Redirect enqueues both sides", async () => {
    const s = await setup();
    await record(s, attach("c-1", [12]));
    await redirect(s, attach("c-2", [12]));
    expect((await effects(s)).slice(1)).toEqual([
      { kind: ISSUE_LINK_EFFECT, key: "routing:p-1:m-1:2:c-1:12", payload: payload(C1, 12) },
      { kind: ISSUE_LINK_EFFECT, key: "routing:p-1:m-1:2:c-2:12", payload: payload(C2, 12) },
    ]);
  });

  test("Same change enqueues nothing", async () => {
    const s = await setup();
    await record(s, attach("c-1", [12]));
    await redirect(s, attach("c-1", [12]));
    expect((await effects(s)).map((e) => e.key)).toEqual(["routing:p-1:m-1:1:c-1:12"]);
    expect(await links(s)).toEqual(new Map([[C1, [12]]]));
  });

  test("a link added again by a later entry has a new key", async () => {
    const s = await setup();
    await record(s, attach("c-1", [12]));
    await redirect(s, { decision: "reply" });
    await redirect(s, attach("c-1", [12]));
    expect((await effects(s)).map((e) => e.key)).toEqual([
      "routing:p-1:m-1:1:c-1:12",
      "routing:p-1:m-1:2:c-1:12",
      "routing:p-1:m-1:3:c-1:12",
    ]);
  });

  test("a kept link left behind enqueues nothing for it", async () => {
    const s = await setup();
    await record(s, attach("c-1", [12]));
    await redirect(s, attach("c-2", [12]), true);
    await redirect(s, attach("c-1", [12]));
    expect((await effects(s)).map((e) => e.key)).toEqual([
      "routing:p-1:m-1:1:c-1:12",
      "routing:p-1:m-1:2:c-2:12",
      "routing:p-1:m-1:3:c-2:12",
    ]);
  });
});

describe("change issue links read", () => {
  test("Links of several messages are merged", async () => {
    const s = await setup();
    await record(s, attach("c-1", [12]));
    await record(s, attach("c-1", [9, 12]), { messageId: "m-2" });
    await record(s, attach("c-9", [5]), { projectId: "p-2", messageId: "m-3" });
    s.queries.reset();
    s.tracer.spans.length = 0;
    expect(await links(s)).toEqual(new Map([[C1, [9, 12]]]));
    expect(s.queries.count).toBe(1);
    expect(s.tracer.spans).toEqual([
      { name: "routing.change-issues", attributes: { "project.id": "p-1" } },
    ]);
  });
});
