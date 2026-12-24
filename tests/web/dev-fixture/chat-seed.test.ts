import { afterEach, describe, expect, test } from "bun:test";
import { idOf, ok, type ProjectId } from "@livespec/contracts";
import type { DocItem } from "@livespec/durable-docs";
import { extractChips } from "@livespec/references";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "@livespec/orchestrator/testing";
import {
  setupChanges,
  type Harness as ChangesHarness,
} from "../../../packages/changes/tests/server/test-support.ts";
import {
  setupShapings,
  type Harness as ShapingsHarness,
} from "../../../packages/shapings/tests/server/test-support.ts";
import { InMemoryForge, ManualClock } from "@livespec/contracts/fakes";
import type { ForgeItemAnswer } from "@livespec/forge-items";
import {
  changeForgeItemOn,
  seedChatOn,
  type ChatSeedInput,
  type ChatSeedPorts,
} from "../../../apps/web/src/lib/features/dev-fixture/server/chat-seed.ts";
import { createFixtureGates } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-gates.ts";
import { createFixtureSignals } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-signals.ts";

let orch: OrchestratorTestbed | undefined;
let ch: ChangesHarness | undefined;
let sh: ShapingsHarness | undefined;
afterEach(async () => {
  await orch?.dispose();
  await ch?.dispose();
  await sh?.dispose();
  orch = ch = sh = undefined;
});

const repoRef = { host: "github.com", owner: "acme", name: "chat" };

const COPY = {
  kind: "issue",
  number: 12,
  title: "Rate limit bug",
  body: "",
  state: "open",
  version: 1,
  readAt: new Date(0),
} as const;

async function setup() {
  orch = await setupOrchestrator();
  ch = await setupChanges();
  sh = await setupShapings();
  const o = orch;
  const c = ch;
  const forge = new InMemoryForge({ marker: "m", clock: new ManualClock(new Date(0)) });
  const connected: string[] = [];
  const projectConnections: string[] = [];
  const requestsOpened: unknown[] = [];
  const docs: DocItem[] = [];
  const failed: string[] = [];
  const loads: { numbers: number[]; mode: string; states: string[]; readsFailed: boolean }[] = [];
  const copyStatus: { value: ForgeItemAnswer["status"] } = { value: "known" };
  const answerOf = (status: ForgeItemAnswer["status"]): ForgeItemAnswer =>
    status === "known" ? { status, item: COPY } : { status };
  const statesOf = async (numbers: readonly number[]) => {
    const read = await forge.getItems(repoRef, numbers);
    return read.ok ? read.value.map((i) => i.state) : [];
  };
  const gates = createFixtureGates(async () => c.gates);
  const signals = createFixtureSignals(async () => c.bus, c.deps.ids);
  const ports: ChatSeedPorts = {
    projects: {
      ensure: async (_repo, connection) => {
        projectConnections.push(connection);
        return P1;
      },
    },
    forge: {
      connect: async (repo) => {
        connected.push(repo);
        forge.addRepository({ repo: repoRef, defaultBranch: "main", private: false });
        return "github:github.com:chat-fixture";
      },
      seedItem: (_ref, _repo, item) => forge.seedItem(repoRef, item),
      setItemState: (_ref, _repo, number, state) => forge.setItemState(repoRef, number, state),
      failItemReads: (ref) => void failed.push(ref),
    },
    items: {
      load: async (_projectId, items, mode) => {
        const numbers = items.map((i) => i.number);
        const states = await statesOf(numbers);
        loads.push({ numbers, mode, states, readsFailed: failed.length > 0 });
        return items.map((): ForgeItemAnswer => answerOf(copyStatus.value));
      },
    },
    steps: { changes: c.service, shapings: sh.service, gates, signals },
    docs: { living: async () => docs },
    requests: {
      open: async (raw) => {
        requestsOpened.push(raw);
        return ok({ id: idOf("request", `request-${requestsOpened.length}`), version: 1 });
      },
    },
    orchestrator: {
      // A thread reply of a change needs the orchestrator's own copy of that change.
      postUserMessage: async (input) => {
        if (input.thread?.kind === "change") {
          o.changes.add({ id: input.thread.id, projectId: input.projectId, stage: "started" });
        }
        return o.service.postUserMessage(input);
      },
      postOrchestratorMessage: (input) => o.service.postOrchestratorMessage(input),
    },
    routing: o.routing,
  };
  return {
    ports,
    forge,
    connected,
    projectConnections,
    requestsOpened,
    docs,
    failed,
    loads,
    statesOf,
    copyStatus,
  };
}

const SEED: ChatSeedInput = {
  changes: [
    { name: "build-change", phase: "build" },
    { name: "dead-end", abandon: true },
  ],
  requests: [{ change: "build-change", ask: "Ship it?", whyNow: "Blocks the build" }],
  shapings: [{ title: "Rate limits" }],
  forgeItems: [
    { number: 12, kind: "issue", title: "Rate limit bug", state: "open" },
    { number: 30, kind: "pull-request", title: "Add header", state: "merged" },
  ],
  messages: [
    { author: "user", text: "routed {change:build-change}", routing: { decision: "reply" } },
    {
      author: "user",
      text: "redirected",
      routing: { decision: "reply" },
      redirects: [{ decision: "attach", change: "build-change" }],
    },
    { author: "user", text: "unrouted" },
    { author: "user", text: "thread reply", thread: "change:build-change" },
    {
      author: "orchestrator",
      text: "see {request:Ship it?}",
      widgets: ["{change:build-change}"],
    },
  ],
};

async function listed(projectId: ProjectId) {
  const page = await orch!.service.listMessages(projectId, { limit: 30 });
  if (!page.ok) throw new Error(page.error.code);
  return page.value.entries.toReversed();
}

describe("seedChatOn", () => {
  test("returns the ids and stores messages with the seeded routing", async () => {
    const { ports } = await setup();
    const seeded = await seedChatOn(ports, SEED);
    expect(Object.keys(seeded.ids).toSorted()).toEqual([
      "Rate limits",
      "Ship it?",
      "build-change",
      "dead-end",
      "message-1",
      "message-2",
      "message-3",
      "message-4",
      "message-5",
    ]);
    const entries = await listed(seeded.projectId);
    expect(entries.map((e) => e.routing?.current.decision)).toEqual([
      "reply",
      "attach",
      undefined,
      "attach", // the thread reply was routed by the application itself
      undefined,
    ]);
    expect(entries[1]?.routing?.redirects).toHaveLength(1);
    expect(entries[1]?.routing?.routing.decision).toBe("reply");
  });

  test("turns placeholders into chips and widgets into references", async () => {
    const { ports } = await setup();
    const seeded = await seedChatOn(ports, SEED);
    const entries = await listed(seeded.projectId);
    const first = entries[0]?.message;
    const chips = extractChips(first?.text ?? "");
    expect(chips.map((c) => [c.label, c.reference.kind, c.reference.id])).toEqual([
      ["build-change", "change", seeded.ids["build-change"] ?? ""],
    ]);
    const last = entries[4]?.message;
    expect(extractChips(last?.text ?? "").map((c) => c.reference.kind)).toEqual(["request"]);
    expect(last?.widgets.map((w) => [w.kind, w.id])).toEqual([
      ["change", seeded.ids["build-change"] ?? ""],
    ]);
  });

  test("a requirement placeholder becomes a chip of the living requirement", async () => {
    const { ports, docs } = await setup();
    docs.push({
      kind: "requirement",
      id: idOf("doc", "d-1"),
      version: 3,
      content: { name: "Per-IP cap" },
    } as unknown as DocItem);
    const seeded = await seedChatOn(ports, {
      messages: [{ author: "orchestrator", text: "see {requirement:Per-IP cap}" }],
    });
    const [entry] = await listed(seeded.projectId);
    expect(extractChips(entry?.message.text ?? "").map((c) => [c.label, c.reference])).toEqual([
      ["Per-IP cap", { kind: "requirement", id: "d-1", version: 3 }],
    ]);
  });

  test("advanceTo moves a change on after the messages are posted", async () => {
    const { ports } = await setup();
    await seedChatOn(ports, {
      changes: [{ name: "late", phase: "define", advanceTo: "build" }],
      messages: [{ author: "orchestrator", text: "Started.", widgets: ["{change:late}"] }],
    });
    const rows = await ch!.service.listChanges(P1);
    expect(rows.find((r) => r.name === "late")?.state).toMatchObject({
      phase: { phaseId: "build" },
    });
  });

  test("states the changes, request and Shaping", async () => {
    const { ports, requestsOpened } = await setup();
    const seeded = await seedChatOn(ports, SEED);
    const rows = new Map(
      (await ch!.service.listChanges(seeded.projectId)).map((r) => [r.name, r.state]),
    );
    expect(rows.get("build-change")).toMatchObject({
      stage: "started",
      phase: { phaseId: "build" },
    });
    expect(rows.get("dead-end")).toMatchObject({ stage: "closed" });
    expect(requestsOpened).toHaveLength(1);
    expect(requestsOpened[0]).toMatchObject({ kind: "question", content: { ask: "Ship it?" } });
    expect((await sh!.service.listShapings(seeded.projectId)).map((s) => s.title)).toEqual([
      "Rate limits",
    ]);
  });

  test("connects the fixture account and places the forge items", async () => {
    const { ports, forge, connected, projectConnections } = await setup();
    await seedChatOn(ports, SEED);
    expect(connected).toEqual(["chat"]);
    expect(projectConnections).toEqual(["github:github.com:chat-fixture"]);
    const found = await forge.searchItems(repoRef, "Add header");
    expect(found.ok && found.value.map((i) => [i.number, i.kind, i.state])).toEqual([
      [30, "pull-request", "merged"],
    ]);
  });

  test("forge unavailable keeps conn-1 and connects nothing", async () => {
    const { ports, connected, projectConnections } = await setup();
    await seedChatOn(ports, { ...SEED, forge: "unavailable" });
    expect(connected).toEqual([]);
    expect(projectConnections).toEqual(["conn-1"]);
  });

  test("forge read-fails connects and makes item reads fail", async () => {
    const { ports, connected, projectConnections, failed } = await setup();
    await seedChatOn(ports, { ...SEED, forge: "read-fails" });
    expect(connected).toEqual(["chat"]);
    expect(projectConnections).toEqual(["github:github.com:chat-fixture"]);
    expect(failed).toEqual(["github:github.com:chat-fixture"]);
  });
});

describe("seeded copies of forge items", () => {
  const COPIED: ChatSeedInput = {
    forge: "read-fails",
    forgeItems: [
      { number: 12, kind: "issue", title: "Rate limit bug", state: "closed", copy: "open" },
      { number: 13, kind: "issue", title: "No copy", state: "open" },
    ],
    messages: [],
  };

  test("an item with a copy is loaded in that state before it gets its forge state", async () => {
    const { ports, loads, statesOf } = await setup();
    await seedChatOn(ports, COPIED);
    expect(loads).toEqual([{ numbers: [12], mode: "now", states: ["open"], readsFailed: false }]);
    expect(await statesOf([12, 13])).toEqual(["closed", "open"]);
  });

  test("a copy that was not loaded fails the seed", async () => {
    const { ports, copyStatus } = await setup();
    copyStatus.value = "unread";
    await expect(seedChatOn(ports, COPIED)).rejects.toThrow("seed: no copy of item 12");
  });

  test("changing an item changes the forge and loads it only when asked", async () => {
    const { ports, loads, statesOf } = await setup();
    const { projectId } = await seedChatOn(ports, {
      forgeItems: [{ number: 12, kind: "issue", title: "Rate limit bug", state: "open" }],
      messages: [],
    });
    const changes = {
      forge: ports.forge,
      items: ports.items,
      projects: { find: async () => ({ connection: "conn", repo: "chat" }) },
    };
    await changeForgeItemOn(changes, { projectId, number: 12, state: "closed", load: false });
    expect(await statesOf([12])).toEqual(["closed"]);
    expect(loads).toEqual([]);
    await changeForgeItemOn(changes, { projectId, number: 12, state: "open", load: true });
    expect(loads).toEqual([{ numbers: [12], mode: "now", states: ["open"], readsFailed: false }]);
  });
});
