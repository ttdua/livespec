import { domainError, err } from "@livespec/contracts";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { sql } from "kysely";
import { FakeForgeItemsForge, forgeItem } from "../testing/index.ts";
import {
  issue,
  P1,
  P2,
  pullRequest,
  setupInMemory,
  setupService,
  stateOf,
  statusOf,
} from "./test-support.ts";

let h: Awaited<ReturnType<typeof setupInMemory>>;
beforeEach(async () => {
  h = await setupInMemory();
});
afterEach(() => h.dispose());

const copies = () =>
  h.store.db
    .selectFrom("forge_items")
    .selectAll()
    .orderBy("project_id")
    .orderBy("number")
    .execute();

const load = (numbers: number | number[], mode: "if-old" | "now" = "if-old") =>
  h.service.load(P1, [numbers].flat().map(issue), mode);

describe("Stored copy of a forge item", () => {
  test("Only items asked for are stored", async () => {
    for (let n = 1; n <= 200; n++) h.seed(n);
    await load(12);
    expect((await copies()).map((c) => c.number)).toEqual([12]);
  });

  test("Item deleted on the forge", async () => {
    await h.store.db
      .insertInto("forge_items")
      .values({
        project_id: P1,
        number: 12,
        kind: "issue",
        title: "Gone",
        body: "b",
        state: "open",
        version: 3,
        read_at: 0,
      })
      .execute();
    const [answer] = await load(12);
    expect(answer).toMatchObject({
      status: "known",
      item: { title: "Gone", state: "open", version: 3, readAt: h.clock.now() },
    });
    await load(12);
    expect(h.reads).toHaveLength(1);
    expect(h.published()).toEqual([]);
  });

  test("Same number in two projects", async () => {
    h.seed(12, "one", "issue", P1);
    h.seed(12, "two", "issue", P2);
    await load(12);
    await h.service.load(P2, [issue(12)], "if-old");
    expect((await copies()).map((c) => [c.project_id, c.title])).toEqual([
      [P1, "one"],
      [P2, "two"],
    ]);
  });
});

describe("Version of a forge item", () => {
  test("Closed issue raises the version", async () => {
    h.seed(12);
    await load(12);
    h.forge.setItemState(h.repo, 12, "closed");
    const [answer] = await load(12, "now");
    expect(answer).toMatchObject({ item: { state: "closed", version: 2 } });
    expect(h.published()).toEqual([
      { projectId: P1, kind: "issue", number: 12, version: 1 },
      { projectId: P1, kind: "issue", number: 12, version: 2 },
    ]);
  });

  test("Unchanged item", async () => {
    h.seed(12);
    await load(12);
    const [answer] = await load(12, "now");
    expect(answer).toMatchObject({ item: { version: 1 } });
    expect(h.published()).toHaveLength(1);
  });
});

describe("Loading forge items", () => {
  test("Fresh copy is not read", async () => {
    h.seed(12);
    await load(12);
    h.clock.advance(59_000);
    expect(stateOf(await load(12))).toBe("open");
    expect(h.reads).toHaveLength(1);
  });

  test("Old copy is read again", async () => {
    h.seed(12);
    await load(12);
    h.forge.setItemState(h.repo, 12, "closed");
    h.clock.advance(60_000);
    expect(stateOf(await load(12))).toBe("closed");
  });

  test("Forced read of a fresh copy", async () => {
    h.seed(12);
    await load(12);
    h.forge.setItemState(h.repo, 12, "closed");
    h.clock.advance(5_000);
    expect(stateOf(await load(12, "now"))).toBe("closed");
  });

  test("Only what is needed is read", async () => {
    for (let n = 1; n <= 5; n++) h.seed(n);
    await load([2, 4]);
    const answers = await load([5, 4, 3, 2, 1]);
    expect(h.reads).toEqual([
      [2, 4],
      [5, 3, 1],
    ]);
    expect(answers.map((a) => (a.status === "known" ? a.item.number : a.status))).toEqual([
      5, 4, 3, 2, 1,
    ]);
  });

  test("an issue and a pull request with one number read it once", async () => {
    h.seed(30, "thirty", "pull-request");
    const answers = await h.service.load(P1, [issue(30), pullRequest(30)], "if-old");
    expect(statusOf(answers)).toEqual(["missing", "known"]);
    expect(h.reads).toEqual([[30]]);
  });

  test("no items read nothing", async () => {
    expect(await h.service.load(P1, [], "now")).toEqual([]);
    expect(h.reads).toEqual([]);
  });
});

describe("Items the forge does not have", () => {
  test("Unknown number is not read again at once", async () => {
    expect(statusOf(await load(999))).toEqual(["missing"]);
    h.clock.advance(10_000);
    expect(statusOf(await load(999))).toEqual(["missing"]);
    expect(h.reads).toHaveLength(1);
  });

  test("Wrong kind", async () => {
    h.seed(30, "thirty", "pull-request");
    await h.service.load(P1, [pullRequest(30)], "if-old");
    expect(statusOf(await load(30))).toEqual(["missing"]);
  });

  test("Number created later", async () => {
    await load(999);
    h.seed(999);
    h.clock.advance(60_000);
    expect(statusOf(await load(999))).toEqual(["known"]);
    expect(await h.store.db.selectFrom("forge_item_misses").selectAll().execute()).toEqual([]);
  });
});

describe("Failed forge reads", () => {
  test("Forge down with a copy", async () => {
    h.seed(12);
    await load(12);
    h.clock.advance(5 * 60_000);
    h.forge.failNext("getItems", "unavailable");
    expect(stateOf(await load(12))).toBe("open");
  });

  test("Forge down without a copy", async () => {
    h.seed(12);
    h.forge.failNext("getItems", "rate-limited");
    expect(statusOf(await load(12))).toEqual(["unread"]);
    expect(await copies()).toEqual([]);
    expect(h.logs).toEqual([
      { msg: "forge items read failed", fields: { projectId: P1, code: "rate-limited" } },
    ]);
  });

  test("Forge down after a miss", async () => {
    await load(999);
    h.clock.advance(10_000);
    h.forge.failNext("getItems", "unavailable");
    expect(statusOf(await load(999, "now"))).toEqual(["unread"]);
  });

  test("a project whose forge cannot be resolved answers unread", async () => {
    const down = await setupService({
      forProject: async () => err(domainError("unauthorized", "no token")),
    });
    expect(statusOf(await down.service.load(P1, [issue(12)], "now"))).toEqual(["unread"]);
    expect(down.logs).toEqual([
      { msg: "forge items read failed", fields: { projectId: P1, code: "unauthorized" } },
    ]);
    await down.dispose();
  });

  test("a forge that throws answers like a failed one", async () => {
    const forge = new FakeForgeItemsForge();
    const t = await setupService(forge);
    const answers = t.service.load(P1, [issue(12)], "now");
    await forge.throws(0);
    expect(statusOf(await answers)).toEqual(["unread"]);
    expect(t.logs).toEqual([
      { msg: "forge items read failed", fields: { projectId: P1, code: "unavailable" } },
    ]);
    await t.dispose();
  });

  test("a failed store write is logged and does not reject", async () => {
    const forge = new FakeForgeItemsForge();
    const t = await setupService(forge);
    await sql`
      create trigger no_writes before insert on forge_items begin select raise(abort, 'full'); end
    `.execute(t.store.db);
    const answers = t.service.load(P1, [issue(12)], "now");
    await forge.answer(0, [forgeItem(12, "open", { title: "secret title" })]);
    expect(statusOf(await answers)).toEqual(["unread"]);
    expect(t.logs).toEqual([
      {
        msg: "forge items read failed",
        fields: { projectId: P1, code: "store-failed", errorName: "SQLiteError" },
      },
    ]);
    expect(t.published()).toEqual([]);
    await t.dispose();
  });
});

describe("Looking up stored copies", () => {
  test("Lookup of several items", async () => {
    h.seed(2);
    await load([2, 3]);
    h.clock.advance(5 * 60_000);
    h.seed(1);
    await load(1);
    h.reads.length = 0;
    const answers = await h.service.lookup(P1, [issue(1), issue(2), issue(3), issue(4)]);
    expect(answers.map((a) => [a.status, a.due])).toEqual([
      ["known", false],
      ["known", true],
      ["missing", true],
      ["unread", true],
    ]);
    expect(h.reads).toEqual([]);
  });

  test("Lookup with the wrong kind", async () => {
    h.seed(30, "thirty", "pull-request");
    await h.service.load(P1, [pullRequest(30)], "if-old");
    expect(await h.service.lookup(P1, [issue(30)])).toEqual([{ status: "missing", due: false }]);
  });
});

describe("Forge item loads are traced", () => {
  test("Load span", async () => {
    await load([1, 2], "now");
    expect(h.spans).toEqual([
      {
        name: "forge-items.load",
        attributes: { "project.id": P1, "item.count": 2, "load.mode": "now" },
      },
    ]);
  });
});
