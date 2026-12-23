import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type DomainEvent,
  type ProjectId,
} from "@livespec/contracts";
import { transact } from "@livespec/store";
import { ISSUE_LINK_EFFECT, linkDiff, type IssueLinkPayload } from "../domain/issue-links.ts";
import { validateRecord, validateRouting } from "../domain/routing.ts";
import type { RedirectOptions, Routing, RoutingRecord } from "../domain/values.ts";
import { reposFor, type InputsDeps, type InputsUnit } from "./deps.ts";

export type { InputsUnit };
import { publishAfterCommit, traced } from "@livespec/contracts/app";

export type RoutingLog = {
  record(raw: unknown): Async<RoutingRecord, "invalid-routing" | "already-routed">;
  redirect(
    p: ProjectId,
    m: string,
    raw: unknown,
    opts?: RedirectOptions,
  ): Async<RoutingRecord, "invalid-routing" | "routing-not-found">;
  /** Issue numbers linked to each change of the project: distinct, ascending; no empty entry. */
  changeIssues(p: ProjectId): Promise<ReadonlyMap<ChangeId, readonly number[]>>;
  get(p: ProjectId, m: string): Async<RoutingRecord, "routing-not-found" | "store-failed">;
  /** One entry per id, in order; `undefined` where no record exists. */
  list(
    p: ProjectId,
    messageIds: readonly string[],
  ): Promise<readonly (RoutingRecord | undefined)[]>;
};

export type RoutingDeps = Pick<
  InputsDeps,
  "db" | "repos" | "clock" | "ids" | "bus" | "logger" | "tracer"
>;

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

type LinkUpdate = {
  readonly projectId: ProjectId;
  readonly messageId: string;
  /** Number of the routing entry being stored; it makes the effect keys unique. */
  readonly entry: number;
  readonly before: Routing | undefined;
  readonly after: Routing;
  readonly keepLinks: boolean;
};

/** Writes the link changes of one routing entry and one effect for each, in the caller's unit. */
async function updateIssueLinks(
  deps: RoutingDeps,
  unit: InputsUnit,
  { projectId, messageId, entry, before, after, keepLinks }: LinkUpdate,
): Promise<void> {
  const { routing } = reposFor(deps.repos, unit);
  if (keepLinks) {
    const leftBehind = linkDiff(before, after, false).removed;
    await routing.keepLinks(projectId, messageId, leftBehind);
  }
  const diff = linkDiff(before, after, keepLinks);
  const changed = [
    ...(await routing.removeLinks(projectId, messageId, diff.removed)),
    ...(await routing.addLinks(projectId, messageId, diff.added)),
  ];
  for (const { changeId, issue } of changed) {
    const payload: IssueLinkPayload = { projectId, changeId, issue };
    await unit.enqueueEffect({
      kind: ISSUE_LINK_EFFECT,
      idempotencyKey: `routing:${projectId}:${messageId}:${entry}:${changeId}:${issue}`,
      payload,
    });
  }
}

/** Stores a routing record inside the caller's unit; the caller publishes the unit's events after commit. */
export async function recordInUnit(
  deps: RoutingDeps,
  unit: InputsUnit,
  raw: unknown,
): Async<RoutingRecord, "invalid-routing" | "already-routed"> {
  const valid = validateRecord(raw);
  if (!valid.ok) return err(valid.error);
  const { projectId, messageId } = valid.value;
  const { routing } = reposFor(deps.repos, unit);
  const added = await routing.insert({ ...valid.value, at: deps.clock.now() });
  if (!added) {
    return err(
      domainError("already-routed", `message ${messageId} is already routed`, {
        messageId,
        projectId,
      }),
    );
  }
  await updateIssueLinks(deps, unit, {
    projectId,
    messageId,
    entry: 1,
    before: undefined,
    after: valid.value.routing,
    keepLinks: false,
  });
  unit.recordEvent(messageRouted(deps, projectId, messageId, valid.value.routing));
  const stored = await routing.find(projectId, messageId);
  if (stored === undefined)
    throw new Error(`routing ${projectId}/${messageId} vanished after insert`);
  return ok(stored);
}

/** Appends a redirect inside the caller's unit; the caller publishes the unit's events after commit. */
export async function redirectInUnit(
  deps: RoutingDeps,
  unit: InputsUnit,
  projectId: ProjectId,
  messageId: string,
  raw: unknown,
  opts: RedirectOptions = {},
): Async<RoutingRecord, "invalid-routing" | "routing-not-found"> {
  const valid = validateRouting(raw);
  if (!valid.ok) return err(valid.error);
  const { routing } = reposFor(deps.repos, unit);
  const before = await routing.find(projectId, messageId);
  if (before === undefined) return notFound(projectId, messageId);
  await routing.appendRedirect(projectId, messageId, valid.value, deps.clock.now());
  await updateIssueLinks(deps, unit, {
    projectId,
    messageId,
    // The record is entry 1.
    entry: before.redirects.length + 2,
    before: before.current,
    after: valid.value,
    keepLinks: opts.keepLinks ?? false,
  });
  unit.recordEvent(messageRouted(deps, projectId, messageId, valid.value));
  const stored = await routing.find(projectId, messageId);
  if (stored === undefined) {
    throw new Error(`routing ${projectId}/${messageId} vanished after redirect`);
  }
  return ok(stored);
}

async function record(
  deps: RoutingDeps,
  raw: unknown,
): Async<RoutingRecord, "invalid-routing" | "already-routed"> {
  const { value, events } = await transact(deps.db, deps.clock, (unit: InputsUnit) =>
    recordInUnit(deps, unit, raw),
  );
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

async function redirect(
  deps: RoutingDeps,
  p: ProjectId,
  m: string,
  raw: unknown,
  opts: RedirectOptions | undefined,
): Async<RoutingRecord, "invalid-routing" | "routing-not-found"> {
  const { value, events } = await transact(deps.db, deps.clock, (unit: InputsUnit) =>
    redirectInUnit(deps, unit, p, m, raw, opts),
  );
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

async function get(
  deps: RoutingDeps,
  p: ProjectId,
  m: string,
): Async<RoutingRecord, "routing-not-found" | "store-failed"> {
  try {
    const found = await deps.repos(deps.db).routing.find(p, m);
    return found === undefined ? notFound(p, m) : ok(found);
  } catch (error) {
    deps.logger.error("routing read failed", {
      projectId: p,
      messageId: m,
      errorName: error instanceof Error ? error.name : "unknown",
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    return err(
      domainError("store-failed", "the routing record could not be read", {
        projectId: p,
        messageId: m,
      }),
    );
  }
}

export function createRoutingLog(deps: RoutingDeps): RoutingLog {
  return {
    record: (raw) => traced(deps.tracer, "routing.record", {}, () => record(deps, raw)),
    redirect: (p, m, raw, opts) =>
      traced(deps.tracer, "routing.redirect", { "project.id": p, "message.id": m }, () =>
        redirect(deps, p, m, raw, opts),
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
    changeIssues: (p) =>
      deps.tracer.span("routing.change-issues", () => deps.repos(deps.db).routing.changeIssues(p), {
        "project.id": p,
      }),
    get: (p, m) => get(deps, p, m),
  };
}
