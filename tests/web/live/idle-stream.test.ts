import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjectService, sqliteRepositories, type ProjectsTables } from "@livespec/projects";
import { fakeProjectUnits } from "@livespec/projects/fakes";
import { systemClock, systemIdGenerator, noopTracer } from "@livespec/contracts/system";
import { InMemoryEventBus, noopLogger } from "@livespec/contracts/fakes";
import { openStore, type OutboxTables } from "@livespec/store";
import { bodyOf } from "../support/helpers.ts";
import { IDLE_TIMEOUT_SECONDS } from "../../../apps/web/src/lib/server/daemon/serve-options.ts";
import { HEARTBEAT_INTERVAL_MS } from "../../../apps/web/src/lib/server/daemon/stream-heartbeat.ts";
import { launchServer, remoteUrl } from "../../support/web-binary.ts";

const IDLE_MS = IDLE_TIMEOUT_SECONDS * 1000 + 10_000;
setDefaultTimeout(IDLE_MS + 120_000);

const ATTENTION = "src/lib/features/shell/remote/attention.remote.ts";
const SPECS = "src/lib/features/specs/remote/specs.remote.ts";
const ITEM = "src/lib/features/dialogs/remote/item.remote.ts";
const CHAT = "src/lib/features/chat/remote/chat.remote.ts";
/** devalue for `{ slot: "t/0", gen: 1, refs: [{ kind: "unknown", id: "a" }] }`. */
const REFS = [{ slot: 1, gen: 2, refs: 3 }, "t/0", 1, [4], { kind: 5, id: 6 }, "unknown", "a"];

/** Reads a live stream in the background, counting SSE frames (split on a blank line). */
function watch(response: Response) {
  const seen = { data: 0, comments: 0, closed: false };
  const reader = bodyOf(response).getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  void (async () => {
    for (;;) {
      const chunk = await reader.read().catch(() => ({ done: true, value: undefined }));
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const frames = buffer.split("\n\n");
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        if (frame.startsWith(": ")) seen.comments += 1;
        else if (frame.startsWith("data: ")) seen.data += 1;
      }
    }
    seen.closed = true;
  })();
  return { seen, cancel: () => reader.cancel().catch(() => undefined) };
}

/**
 * The compiled binary registers no dialog kind and no attention source, and no HTTP path
 * publishes a `request.opened` event or changes an item, so a data change cannot be caused from
 * outside. The test proves the connection half of the scenario instead: both live streams stay
 * open past the idle timeout and keep receiving comments, so a later change has a live
 * connection to travel on. Delivery of the change itself is unit-tested (live-value tests).
 */
test.concurrent("live streams stay open and alive past the connection idle timeout", async () => {
  const server = await launchServer();
  try {
    const abort = new AbortController();
    const open = (url: URL) =>
      fetch(url, { headers: { accept: "text/event-stream" }, signal: abort.signal });
    const waiting = watch(await open(remoteUrl(server.base, ATTENTION, "waitingForYou", ["p1"])));
    const items = watch(await open(remoteUrl(server.base, ITEM, "watchItems", REFS)));

    await Bun.sleep(IDLE_MS);

    const minHeartbeats = Math.floor(IDLE_MS / HEARTBEAT_INTERVAL_MS) - 1;
    for (const stream of [waiting, items]) {
      expect(stream.seen.data).toBeGreaterThanOrEqual(1);
      expect(stream.seen.closed).toBe(false);
      expect(stream.seen.comments).toBeGreaterThanOrEqual(minHeartbeats);
    }
    abort.abort();
    await waiting.cancel();
    await items.cancel();
  } finally {
    await server.dispose();
  }
});

/**
 * The binary has no HTTP path that adds a project, and `watchSpecs` answers 404 for an unknown
 * one. So the test starts the binary once on its own data dir (which creates and migrates the
 * database), stops it, adds a project through the `@livespec/projects` service over the same
 * file, closes that store, and starts the binary again.
 */
async function launchWithProject(data: string) {
  const first = await launchServer({ LIVESPEC_DATA_DIR: data });
  await first.stop();
  await first.dispose();
  const db = openStore<OutboxTables & ProjectsTables>(join(data, "livespec.db"));
  try {
    const projects = createProjectService({
      db,
      repos: sqliteRepositories,
      clock: systemClock,
      ids: systemIdGenerator,
      bus: new InMemoryEventBus(),
      logger: noopLogger,
      tracer: noopTracer,
      guarded: fakeProjectUnits(db, systemClock),
    });
    const added = await projects.add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "idle" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
    });
    if (!added.ok) throw new Error(`seeding the project failed: ${added.error.message}`);
    const server = await launchServer({ LIVESPEC_DATA_DIR: data });
    return { server, projectId: added.value.id };
  } finally {
    await db.destroy();
  }
}

test.concurrent(
  "the specs live stream stays open and alive past the connection idle timeout",
  async () => {
    const data = await mkdtemp(join(tmpdir(), "livespec-idle-specs-"));
    const { server, projectId } = await launchWithProject(data);
    try {
      const arg = [projectId];
      const known = await fetch(remoteUrl(server.base, SPECS, "getSpecs", arg));
      expect(`seeded project: ${known.status}`).toBe("seeded project: 200");
      const abort = new AbortController();
      const specs = watch(
        await fetch(remoteUrl(server.base, SPECS, "watchSpecs", arg), {
          headers: { accept: "text/event-stream" },
          signal: abort.signal,
        }),
      );

      await Bun.sleep(IDLE_MS);

      expect(specs.seen.data).toBeGreaterThanOrEqual(1);
      expect(specs.seen.closed).toBe(false);
      expect(specs.seen.comments).toBeGreaterThanOrEqual(
        Math.floor(IDLE_MS / HEARTBEAT_INTERVAL_MS) - 1,
      );
      abort.abort();
      await specs.cancel();
    } finally {
      await server.dispose();
      await rm(data, { recursive: true, force: true });
    }
  },
);

test.concurrent(
  "the chat live stream stays open and alive past the connection idle timeout",
  async () => {
    const data = await mkdtemp(join(tmpdir(), "livespec-idle-chat-"));
    const { server, projectId } = await launchWithProject(data);
    try {
      const arg = [projectId];
      const known = await fetch(remoteUrl(server.base, CHAT, "getMessages", [{ projectId }]));
      expect(`seeded project: ${known.status}`).toBe("seeded project: 200");
      await known.arrayBuffer();
      const abort = new AbortController();
      const chat = watch(
        await fetch(remoteUrl(server.base, CHAT, "watchChat", arg), {
          headers: { accept: "text/event-stream" },
          signal: abort.signal,
        }),
      );

      await Bun.sleep(IDLE_MS);

      expect(chat.seen.data).toBeGreaterThanOrEqual(1);
      expect(chat.seen.closed).toBe(false);
      expect(chat.seen.comments).toBeGreaterThanOrEqual(
        Math.floor(IDLE_MS / HEARTBEAT_INTERVAL_MS) - 1,
      );
      abort.abort();
      await chat.cancel();
    } finally {
      await server.dispose();
      await rm(data, { recursive: true, force: true });
    }
  },
);
