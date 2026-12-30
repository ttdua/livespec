import { idOf, type SessionId } from "@livespec/contracts";
import { ScriptedAgentSession } from "@livespec/contracts/fakes";
import type { TriggerRef } from "../../src/domain/trigger-ref.ts";
import type { OpenSessionRequest } from "../../src/server/deps.ts";
import { createBed, PROJECT, type Bed, type BedOptions } from "./index.ts";

export const CHANGE = idOf("change", "change-1");

export function scoutRequest(over: Partial<OpenSessionRequest> = {}): OpenSessionRequest {
  return {
    projectId: PROJECT,
    subject: { kind: "change", id: CHANGE },
    role: "scout",
    cwd: "/work",
    work: { kind: "scout" },
    taskId: "task-1",
    ...over,
  };
}

export function mainRequest(over: Partial<OpenSessionRequest> = {}): OpenSessionRequest {
  return scoutRequest({
    role: "main",
    work: { kind: "main", phase: "build", areas: [], ui: false },
    taskId: "change:change-1",
    ...over,
  });
}

export const SHAPING = idOf("shaping", "shaping-1");

export function shapingRequest(over: Partial<OpenSessionRequest> = {}): OpenSessionRequest {
  return scoutRequest({
    subject: { kind: "shaping", id: SHAPING },
    role: "shaping",
    work: { kind: "shaping" },
    taskId: "shaping:shaping-1",
    brief: {
      kind: "shaping",
      title: "A shaping",
      sources: [{ title: "#1 Issue", body: "" }],
    },
    ...over,
  });
}

export function implementerRequest(over: Partial<OpenSessionRequest> = {}): OpenSessionRequest {
  return scoutRequest({
    role: "implementer",
    work: { kind: "implementer", difficulty: "medium", tags: [], files: [], fixRound: 1 },
    ...over,
  });
}

/** How often `session.ended` was published for `id`, with each reason. */
export const endedReasons = (bed: Bed, id: SessionId): readonly string[] =>
  bed.bus.published.flatMap((e) =>
    e.type === "session.ended" && e.payload.sessionId === id ? [e.payload.reason] : [],
  );

/** A restart: a second pool over the same store with a new agent port, before its recovery. */
export async function restartBed(
  first: Bed,
  options: Pick<BedOptions, "openWork" | "totalSessions"> = {},
): Promise<Bed> {
  await first.pool.dispose();
  for (const s of await first.repo.listLive()) await first.port.close(s.id);
  return createBed({
    continueFrom: { ...first.shared, port: new ScriptedAgentSession() },
    originSet: false,
    ...options,
  });
}

/** Polls until `predicate` holds, a bounded number of event-loop turns. */
export async function until(predicate: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (await predicate()) return;
    await Bun.sleep(5);
  }
  throw new Error("condition not reached");
}

/** Lets every promise that can settle without outside work settle. */
export const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

export async function stateOf(bed: Bed, id: SessionId): Promise<string | undefined> {
  return (await bed.repo.find(id))?.state;
}

export async function openOk(bed: Bed, r: OpenSessionRequest): Promise<SessionId> {
  const opened = await bed.pool.open(r);
  if (!opened.ok) throw new Error(`open failed: ${opened.error.code}`);
  return opened.value;
}

/** Replaces `s` and answers its successor. */
export async function replaceOk(
  bed: Bed,
  s: SessionId,
  o?: { readonly inheritWait?: boolean },
): Promise<SessionId> {
  const replaced = await bed.pool.replace(s, o);
  if (!replaced.ok) throw new Error(`replace failed: ${replaced.error.code}`);
  return replaced.value.session;
}

/** Opens a session and waits until it is idle on the scripted agent. */
export async function openIdle(bed: Bed, r: OpenSessionRequest): Promise<SessionId> {
  const id = await openOk(bed, r);
  await until(async () => (await stateOf(bed, id)) === "idle");
  return id;
}

export const USAGE = { input: 100, output: 10, cacheRead: 80, cacheWrite: 0 };

export async function enqueueOk(
  bed: Bed,
  s: SessionId,
  cls: "answer" | "instruction" | "signal" | "notice",
  text: string,
  trigger?: TriggerRef,
) {
  const queued = await bed.pool.enqueue(
    s,
    { projectId: PROJECT, class: cls, text, idempotencyKey: `${text}-${Math.random()}` },
    trigger,
  );
  if (!queued.ok) throw new Error(`enqueue failed: ${queued.error.code}`);
  return queued.value;
}

/** The bearer token the session was launched with. */
export function tokenOf(bed: Bed, id: SessionId): string {
  const server = bed.port.requestOf(id)?.mcpServers.find((s) => s.name === "livespec");
  if (server?.transport !== "http") throw new Error("no livespec server on the session");
  return server.headers?.["Authorization"]?.replace("Bearer ", "") ?? "";
}

/** Resolves after a scheduler pass that started now, so a wake requested before it has been served. */
export async function schedulerPass(bed: Bed): Promise<void> {
  await bed.bus.publish([
    {
      id: bed.ids.next("event"),
      type: "change.resumed",
      occurredAt: bed.clock.now(),
      projectId: PROJECT,
      payload: { changeId: idOf("change", "unrelated") },
    },
  ]);
}

/** A promise with its resolver, for tests that hold a call open. */
export function gate(): { readonly opened: Promise<void>; open(): void } {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { opened: promise, open: () => resolve() };
}

export const texts = (bed: Bed, id: SessionId): readonly string[] =>
  bed.port.delivered(id).map((d) => d.text);
