import { afterEach, describe, expect, test } from "bun:test";
import {
  InMemoryEventBus,
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { memoryDeciderStore } from "@livespec/decider-system-one/fakes";
import { createDeciderList } from "@livespec/decider-system-one/server";
import type { DeciderEntryForm } from "../../../apps/web/src/lib/features/settings/schemas/decider.schema.ts";
import {
  decidersView,
  moveDecider,
  removeDecider,
  saveDecider,
  setStrategy,
  switchDecider,
} from "../../../apps/web/src/lib/features/settings/server/deciders.service.ts";

const SECRET = "sk-SECRET-1";

afterEach(() => {
  delete process.env["DECIDER_SERVICE_TEST_KEY"];
});

function setup() {
  process.env["DECIDER_SERVICE_TEST_KEY"] = SECRET;
  return createDeciderList({
    store: memoryDeciderStore(),
    ports: () => {
      throw new Error("no decision is asked");
    },
    random: () => 0,
    clock: new ManualClock(new Date(0)),
    ids: new SequentialIdGenerator(),
    bus: new InMemoryEventBus(),
    logger: noopLogger,
    tracer: noopTracer,
  });
}
type List = ReturnType<typeof setup>;

const form = (id: string, patch: Partial<DeciderEntryForm> = {}): DeciderEntryForm => ({
  id,
  url: "https://api.example.com/v1",
  model: "jev-latest",
  keyEnv: "DECIDER_SERVICE_TEST_KEY",
  timeoutMs: 1500,
  ...patch,
});

const order = async (list: List) => (await decidersView(list)).entries.map((e) => e.id);

async function abc(list: List): Promise<void> {
  for (const id of ["a", "b", "c"]) expect((await saveDecider(list, form(id))).ok).toBe(true);
}

const GONE = [{ path: [], message: "This decider no longer exists.", gone: true as const }];

describe("deciders service", () => {
  test("adds an entry that is on, after the others", async () => {
    const list = setup();
    await abc(list);
    expect(await order(list)).toEqual(["a", "b", "c"]);
    expect((await decidersView(list)).entries[0]).toMatchObject({ ...form("a"), enabled: true });
  });

  test("edits the entry named by originalId and keeps its place and switch", async () => {
    const list = setup();
    await abc(list);
    await switchDecider(list, { id: "b", enabled: false });
    const edited = await saveDecider(list, form("b", { originalId: "b", timeoutMs: 3000 }));
    expect(edited.ok).toBe(true);
    expect((await decidersView(list)).entries[1]).toMatchObject({
      id: "b",
      timeoutMs: 3000,
      enabled: false,
      position: 1,
    });
  });

  test("a changed id on an edit is refused on the id field", async () => {
    const list = setup();
    await abc(list);
    const renamed = await saveDecider(list, form("z", { originalId: "a" }));
    expect(!renamed.ok && renamed.error.map((i) => i.path)).toEqual([["id"]]);
    expect(await order(list)).toEqual(["a", "b", "c"]);
  });

  test("an existing id is refused on the id field", async () => {
    const list = setup();
    await abc(list);
    const again = await saveDecider(list, form("a"));
    expect(!again.ok && again.error).toEqual([
      { path: ["id"], message: "An entry with this id already exists." },
    ]);
    expect(await order(list)).toEqual(["a", "b", "c"]);
  });

  test.each([
    ["http://decider.example.com/v1", "must be HTTPS or a loopback address"],
    ["https://user:pass@decider.example.com/v1", "must not contain credentials"],
  ])("the URL %s is refused on the url field", async (url, message) => {
    const list = setup();
    const refused = await saveDecider(list, form("jev", { url }));
    expect(!refused.ok && refused.error).toEqual([{ path: ["url"], message }]);
    expect(await order(list)).toEqual([]);
  });

  test("turns an entry off without moving it, and removes it", async () => {
    const list = setup();
    await abc(list);
    expect((await switchDecider(list, { id: "a", enabled: false })).ok).toBe(true);
    expect((await decidersView(list)).entries[0]).toMatchObject({ id: "a", enabled: false });
    expect((await removeDecider(list, { id: "a" })).ok).toBe(true);
    expect(await order(list)).toEqual(["b", "c"]);
  });

  test("moves an entry up and down", async () => {
    const list = setup();
    await abc(list);
    expect((await moveDecider(list, { id: "b", direction: "up" })).ok).toBe(true);
    expect(await order(list)).toEqual(["b", "a", "c"]);
    expect((await moveDecider(list, { id: "b", direction: "down" })).ok).toBe(true);
    expect(await order(list)).toEqual(["a", "b", "c"]);
  });

  test.each([
    { id: "a", direction: "up" },
    { id: "c", direction: "down" },
  ] as const)("moving $id $direction at the edge changes nothing", async (move) => {
    const list = setup();
    await abc(list);
    expect((await moveDecider(list, move)).ok).toBe(true);
    expect(await order(list)).toEqual(["a", "b", "c"]);
  });

  test("an unknown entry is a form-level issue", async () => {
    const list = setup();
    for (const result of [
      await removeDecider(list, { id: "ghost" }),
      await switchDecider(list, { id: "ghost", enabled: true }),
      await moveDecider(list, { id: "ghost", direction: "up" }),
      await saveDecider(list, form("ghost", { originalId: "ghost" })),
    ]) {
      expect(!result.ok && result.error).toEqual(GONE);
    }
  });

  test("stores the strategy", async () => {
    const list = setup();
    expect((await setStrategy(list, { strategy: "round-robin" })).ok).toBe(true);
    expect((await decidersView(list)).strategy).toBe("round-robin");
  });

  test("the view holds the name of the key variable and never its value", async () => {
    const list = setup();
    await abc(list);
    const read = JSON.stringify(await decidersView(list));
    expect(read).toContain("DECIDER_SERVICE_TEST_KEY");
    expect(read).not.toContain(SECRET);
  });
});
