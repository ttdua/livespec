import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { setupInputs } from "../testing.ts";

let current: Awaited<ReturnType<typeof setupInputs>> | undefined;
const setup = async () => (current = await setupInputs());
afterEach(() => current?.dispose());

const P1 = idOf("project", "p-1");
type Testbed = Awaited<ReturnType<typeof setupInputs>>;

async function record(s: Testbed, messageId: string, projectId = "p-1") {
  const r = await s.routing.record({
    projectId,
    messageId,
    routing: { decision: "reply" },
    reason: "because",
    evidence: ["quote"],
  });
  if (!r.ok) throw new Error(r.error.code);
}

describe("routing list", () => {
  test("Twenty messages in two queries", async () => {
    const s = await setup();
    const ids = Array.from({ length: 20 }, (_, n) => `m-${n + 1}`);
    for (const m of ids) await record(s, m);
    for (const m of ids.slice(0, 5)) {
      await s.routing.redirect(P1, m, { decision: "command" });
      await s.routing.redirect(P1, m, { decision: "shape" });
    }
    s.queries.reset();
    const listed = await s.routing.list(P1, ids);
    const listQueries = s.queries.count;
    const expected = await Promise.all(
      ids.map(async (m) => {
        const r = await s.routing.get(P1, m);
        return r.ok ? r.value : undefined;
      }),
    );
    expect(listed).toEqual(expected);
    expect(listQueries).toBeLessThanOrEqual(2);
    const span = s.tracer.spans.find((x) => x.name === "routing.list");
    expect(span?.attributes["messages.count"]).toBe(20);
  });

  test("Missing records", async () => {
    const s = await setup();
    await record(s, "m-1");
    const listed = await s.routing.list(P1, ["m-1", "nope"]);
    expect(listed[0]?.messageId).toBe("m-1");
    expect(listed[1]).toBeUndefined();
  });

  test("Records of another project are not returned", async () => {
    const s = await setup();
    await record(s, "m-1", "p-2");
    expect(await s.routing.list(P1, ["m-1"])).toEqual([undefined]);
  });

  test("Duplicate ids yield equal entries", async () => {
    const s = await setup();
    await record(s, "m-1");
    const listed = await s.routing.list(P1, ["m-1", "m-1"]);
    expect(listed).toHaveLength(2);
    expect(listed[0]).toEqual(listed[1]);
    expect(listed[0]).toBeDefined();
  });

  test("Empty ids", async () => {
    const s = await setup();
    s.queries.reset();
    expect(await s.routing.list(P1, [])).toEqual([]);
    expect(s.queries.count).toBe(0);
  });
});
