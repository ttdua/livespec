import { domainError, err, ok, type Async, type ProjectId } from "@livespec/contracts";
import { transact } from "@livespec/store";
import { validateRecord, validateRouting } from "../domain/routing.ts";
import type { RoutingRecord } from "../domain/values.ts";
import { reposFor, type InputsDeps, type InputsUnit } from "./deps.ts";
import { traced } from "@livespec/contracts/app";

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

type RoutingDeps = Pick<InputsDeps, "db" | "repos" | "clock" | "logger" | "tracer">;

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
  const { value } = await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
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
    return ok((await routing.find(projectId, messageId)) as RoutingRecord);
  });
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
  const { value } = await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
    const { routing } = reposFor(deps.repos, uow);
    if (!(await routing.appendRedirect(p, m, valid.value, deps.clock.now()))) return notFound(p, m);
    return ok((await routing.find(p, m)) as RoutingRecord);
  });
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
