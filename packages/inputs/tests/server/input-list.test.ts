import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { InputState } from "../../src/domain/values.ts";
import { sqliteInputsRepositories } from "../../src/store/index.ts";
import { setupInputs } from "../testing.ts";

let current: Awaited<ReturnType<typeof setupInputs>> | undefined;
const setup = async () => (current = await setupInputs());
afterEach(() => current?.dispose());

const S1 = idOf("session", "s-1");
const P1 = idOf("project", "p-1");
type Testbed = Awaited<ReturnType<typeof setupInputs>>;

async function enqueue(
  s: Testbed,
  n: number,
  over: { sessionId?: string; projectId?: string } = {},
) {
  const r = await s.queue.enqueue({
    projectId: "p-1",
    sessionId: "s-1",
    class: "instruction",
    text: `text ${n}`,
    idempotencyKey: `k-${over.sessionId ?? "s-1"}-${over.projectId ?? "p-1"}-${n}`,
    ...over,
  });
  if (!r.ok) throw new Error(r.error.code);
  return r.value.input;
}

describe("list", () => {
  test("Session list in one query", async () => {
    const s = await setup();
    const made = [];
    for (let n = 1; n <= 20; n++) made.push(await enqueue(s, n));
    const repo = sqliteInputsRepositories(s.db).inputs;
    for (const i of made.slice(0, 5)) await repo.markDelivered(i.id, S1, "started", s.clock.now());
    s.queries.reset();
    const listed = await s.queue.list({ sessionId: S1 });
    expect(listed.map((i) => i.id)).toEqual(made.map((i) => i.id));
    expect(listed.map((i) => i.state)).toEqual([
      ...Array<InputState>(5).fill("delivered"),
      ...Array<InputState>(15).fill("queued"),
    ]);
    expect(s.queries.count).toBe(1);
    const span = s.tracer.spans.at(-1);
    expect(span?.name).toBe("inputs.list");
    expect(span?.attributes["inputs.count"]).toBe(20);
  });

  test("State filter", async () => {
    const s = await setup();
    const a = await enqueue(s, 1);
    const b = await enqueue(s, 2);
    await sqliteInputsRepositories(s.db).inputs.markDelivered(a.id, S1, "started", s.clock.now());
    expect(
      (await s.queue.list({ sessionId: S1 }, { states: ["queued"] })).map((i) => i.id),
    ).toEqual([b.id]);
  });

  test("Project list", async () => {
    const s = await setup();
    const a = await enqueue(s, 1);
    await enqueue(s, 2, { projectId: "p-2" });
    const c = await enqueue(s, 3, { sessionId: "s-2" });
    expect((await s.queue.list({ projectId: P1 })).map((i) => i.id)).toEqual([a.id, c.id]);
    expect(s.tracer.spans.at(-1)?.attributes["project.id"]).toBe(P1);
  });

  test("Several sessions in one query, position order", async () => {
    const s = await setup();
    const a = await enqueue(s, 1);
    const b = await enqueue(s, 2, { sessionId: "s-2" });
    await enqueue(s, 3, { sessionId: "s-3" });
    const c = await enqueue(s, 4);
    s.queries.reset();
    const listed = await s.queue.list({ sessionIds: [idOf("session", "s-2"), S1] });
    expect(listed.map((i) => i.id)).toEqual([a.id, b.id, c.id]);
    expect(s.queries.count).toBe(1);
  });

  test("No sessions lists nothing", async () => {
    const s = await setup();
    await enqueue(s, 1);
    s.queries.reset();
    expect(await s.queue.list({ sessionIds: [] })).toEqual([]);
    expect(s.queries.count).toBe(0);
  });

  test("Empty state filter", async () => {
    const s = await setup();
    await enqueue(s, 1);
    s.queries.reset();
    expect(await s.queue.list({ sessionId: S1 }, { states: [] })).toEqual([]);
    expect(s.queries.count).toBe(0);
  });

  test("Omitted states include read and acknowledged", async () => {
    const s = await setup();
    const repo = sqliteInputsRepositories(s.db).inputs;
    const a = await enqueue(s, 1);
    const b = await enqueue(s, 2);
    const c = await enqueue(s, 3);
    const at = s.clock.now();
    for (const i of [a, b, c]) await repo.markDelivered(i.id, S1, "started", at);
    await repo.markRead([b.id], S1, at);
    await repo.acknowledge(c.id, at);
    const listed = await s.queue.list({ sessionId: S1 });
    expect(listed.map((i) => i.state)).toEqual(["delivered", "read", "acknowledged"]);
  });
});
