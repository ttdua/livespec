import {
  domainError,
  err,
  ok,
  type Async,
  type DomainEvent,
  type ProjectId,
} from "@livespec/contracts";
import { transact } from "@livespec/store";
import { validateRecord, validateRouting } from "../domain/routing.ts";
import type { Routing, RoutingRecord } from "../domain/values.ts";
import { reposFor, type InputsDeps, type InputsUnit } from "./deps.ts";
import { publishAfterCommit, traced } from "@livespec/contracts/app";

export type RoutingLog = {
  record(raw: unknown): Async<RoutingRecord, "invalid-routing" | "already-routed">;
  redirect(
    p: ProjectId,
    m: string,
    raw: unknown,
  ): Async<RoutingRecord, "invalid-routing" | "routing-not-found">;
  get(p: ProjectId, m: string): Async<RoutingRecord, "routing-not-found">;
  /** One entry per id, in order; `undefined` where no record exists. */
  list(
    p: ProjectId,
    messageIds: readonly string[],
  ): Promise<readonly (RoutingRecord | undefined)[]>;
};

type RoutingDeps = Pick<InputsDeps, "db" | "repos" | "clock" | "ids" | "bus" | "logger" | "tracer">;

const messageRouted = (
  deps: RoutingDeps,
  projectId: ProjectId,
  messageId: string,
  { decision, changeId }: Routing,
): DomainEvent => ({
  id: deps.ids.next("event"),
  type: "message.routed",
  occurredAt: deps.clock.now(),
  projectId,
  payload: { messageId, decision, ...(changeId === undefined ? {} : { changeId }) },
});

const notFound = (p: ProjectId, m: string) =>
  err(
    domainError("routing-not-found", `message ${m} has no routing record`, {
      messageId: m,
      projectId: p,
    }),
  );

async function record(
  deps: RoutingDeps,
  raw: unknown,
): Async<RoutingRecord, "invalid-routing" | "already-routed"> {
  const valid = validateRecord(raw);
  if (!valid.ok) return err(valid.error);
  const { projectId, messageId } = valid.value;
  const { value, events } = await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
    const { routing } = reposFor(deps.repos, uow);
    const added = await routing.insert({ ...valid.value, at: deps.clock.now() });
    if (!added) {
      return err(
        domainError("already-routed", `message ${messageId} is already routed`, {
          messageId,
          projectId,
        }),
      );
    }
    uow.recordEvent(messageRouted(deps, projectId, messageId, valid.value.routing));
    const stored = await routing.find(projectId, messageId);
    if (stored === undefined)
      throw new Error(`routing ${projectId}/${messageId} vanished after insert`);
    return ok(stored);
  });
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

async function redirect(
  deps: RoutingDeps,
  p: ProjectId,
  m: string,
  raw: unknown,
): Async<RoutingRecord, "invalid-routing" | "routing-not-found"> {
  const valid = validateRouting(raw);
  if (!valid.ok) return err(valid.error);
  const { value, events } = await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
    const { routing } = reposFor(deps.repos, uow);
    if (!(await routing.appendRedirect(p, m, valid.value, deps.clock.now()))) return notFound(p, m);
    uow.recordEvent(messageRouted(deps, p, m, valid.value));
    const stored = await routing.find(p, m);
    if (stored === undefined) throw new Error(`routing ${p}/${m} vanished after redirect`);
    return ok(stored);
  });
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

export function createRoutingLog(deps: RoutingDeps): RoutingLog {
  return {
    record: (raw) => traced(deps.tracer, "routing.record", {}, () => record(deps, raw)),
    redirect: (p, m, raw) =>
      traced(deps.tracer, "routing.redirect", { "project.id": p, "message.id": m }, () =>
        redirect(deps, p, m, raw),
      ),
    list: (p, messageIds) =>
      deps.tracer.span(
        "routing.list",
        async () => {
          if (messageIds.length === 0) return [];
          const found = await deps.repos(deps.db).routing.findMany(p, messageIds);
          return messageIds.map((m) => found.get(m));
        },
        { "project.id": p, "messages.count": messageIds.length },
      ),
    get: async (p, m) => {
      const found = await deps.repos(deps.db).routing.find(p, m);
      return found === undefined ? notFound(p, m) : ok(found);
    },
  };
}
