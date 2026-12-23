import {
  CAPABILITY_TAGS,
  domainError,
  err,
  idOf,
  ok,
  type Async,
  type ProjectId,
  type Result,
  type DomainError,
} from "@livespec/contracts";
import type { Routing, RoutingRecord } from "@livespec/inputs";
import { defineTool, type AnyTool } from "@livespec/mcp";
import * as v from "valibot";
import { routingAttempt } from "../../domain/attempt.ts";
import { forgeItemsOf } from "../../domain/forge-items.ts";
import { parseTarget } from "../../domain/target.ts";
import type { ChatMessage } from "../../domain/message.ts";
import type { OrchestratorDeps } from "../deps.ts";
import type { ForwardRouting } from "../forward.ts";
import { nextEntry, redirectEntry, withIssues } from "../next-entry.ts";
import type { ServiceErrorCode } from "../ports.ts";
import { markRecordRouted, markRoutedFromLog } from "../routed-marker.ts";
import { attachRouting } from "./route-attach.ts";
import type { RouteOutcome } from "./route-outcome.ts";
import { shapeRouting } from "./route-shape.ts";
import { userMessage } from "./user-message.ts";

const NAMED_ISSUES_MAX = 20;

const text = (max: number) => v.pipe(v.string(), v.minLength(1), v.maxLength(max));

const tagList = v.pipe(
  v.array(v.picklist(CAPABILITY_TAGS)),
  v.check((tags) => new Set(tags).size === tags.length, "must not repeat a tag"),
);

const issueList = v.pipe(
  v.array(v.pipe(v.number(), v.integer(), v.minValue(1))),
  v.maxLength(NAMED_ISSUES_MAX),
  v.check((issues) => new Set(issues).size === issues.length, "must not repeat an issue"),
);

const routeArgs = v.strictObject({
  messageId: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
  decision: v.picklist(["reply", "command", "attach", "shape"]),
  reason: text(500),
  evidence: v.pipe(v.array(text(500)), v.minLength(1), v.maxLength(10)),
  target: v.optional(text(400)),
  title: v.optional(text(120)),
  issues: v.optional(issueList),
  tags: v.optional(tagList),
});
type RouteArgs = v.InferOutput<typeof routeArgs>;

const fail = (code: ServiceErrorCode, message: string) => err(domainError(code, message));

/** A left out list is the same as any; a given one must hold the stored numbers. */
function sameIssues(current: Routing, given: readonly number[] | undefined): boolean {
  if (given === undefined) return true;
  const stored = current.issues;
  return stored?.length === given.length && given.every((issue) => stored.includes(issue));
}

/** True when each number is an issue chip of the message. */
function chipsHold(message: ChatMessage, issues: readonly number[]): boolean {
  const chips = forgeItemsOf(message.references).filter((item) => item.kind === "issue");
  return issues.every((issue) => chips.some((chip) => chip.number === issue));
}

/**
 * The decision and target the stored routing amounts to. `attach` stores its change; `shape` stores
 * no target, so a given one is checked against the Shaping that holds the message as a source.
 */
async function sameRouting(
  deps: OrchestratorDeps,
  message: ChatMessage,
  current: Routing,
  args: RouteArgs,
): Promise<boolean> {
  if (current.decision !== args.decision || !sameIssues(current, args.issues)) return false;
  const target = args.target === undefined ? undefined : parseTarget(args.target);
  if (current.decision === "attach") {
    return target?.kind === "change" && target.id === current.changeId;
  }
  if (current.decision === "shape" && args.target !== undefined) {
    return (
      target?.kind === "shaping" &&
      (await deps.shapings.holdsMessage(message.projectId, idOf("shaping", target.id), message.id))
    );
  }
  return true;
}

async function dispatch(
  deps: OrchestratorDeps,
  message: ChatMessage,
  args: RouteArgs,
  request: ForwardRouting,
): Async<RouteOutcome, ServiceErrorCode> {
  if (args.decision === "attach") return attachRouting(deps, message, request, args.target);
  if (args.decision === "shape") {
    const { target, title, tags } = args;
    const { mode, issues } = request;
    return shapeRouting(deps, message, { mode, target, title, tags, issues });
  }
  return ok({ routing: { decision: args.decision } });
}

async function store(
  deps: OrchestratorDeps,
  message: ChatMessage,
  request: ForwardRouting,
  routing: Readonly<Record<string, unknown>>,
): Async<RoutingRecord, ServiceErrorCode> {
  const stored =
    request.mode === "record"
      ? await deps.routing.record({
          projectId: message.projectId,
          messageId: message.id,
          routing: withIssues(routing, request.issues),
          reason: request.reason,
          evidence: request.evidence,
        })
      : await redirectEntry(deps, message.projectId, message.id, routing, request);
  if (stored.ok) await markRecordRouted(deps, stored.value);
  else if (stored.error.code === "already-routed") {
    await markRoutedFromLog(deps, message.projectId, [message.id]);
  }
  return stored;
}

async function forwardRequest(
  deps: OrchestratorDeps,
  handedBackRecord: RoutingRecord | undefined,
  { reason, evidence, issues }: RouteArgs,
): Promise<ForwardRouting> {
  if (handedBackRecord === undefined) {
    return withIssues({ reason, evidence, mode: "record" as const }, issues);
  }
  const next = await nextEntry(deps, handedBackRecord.current, issues);
  return { reason, evidence, mode: "redirect", ...next };
}

/**
 * Routes a user message once. A message marked handed back gets a redirect (even to the same
 * decision); any other routed message answers `ok` with its record for the same decision,
 * target and named issues (a replay), else `already-routed`.
 */
export async function routeMessage(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  args: RouteArgs,
): Async<RoutingRecord, ServiceErrorCode> {
  const found = await userMessage(deps, projectId, args.messageId);
  if (!found.ok) return found;
  const message = found.value;
  const missing = args.evidence.find((quote) => !message.text.includes(quote));
  if (missing !== undefined) {
    return fail("invalid-routing", "evidence must quote the message text");
  }
  if (args.issues !== undefined && !chipsHold(message, args.issues)) {
    return fail("invalid-routing", "issues must be issue chips of the message");
  }
  const existing = await deps.routing.get(projectId, message.id);
  // Only "no record" means not routed; a store failure is not an answer.
  if (!existing.ok && existing.error.code === "store-failed") return existing;
  const record = existing.ok ? existing.value : undefined;
  const handedBack =
    record !== undefined &&
    (await deps.chat.isHandedBack(projectId, message.id, routingAttempt(record)));
  if (record !== undefined && !handedBack) {
    return (await sameRouting(deps, message, record.current, args))
      ? ok(record)
      : fail("already-routed", `message ${message.id} is already routed`);
  }
  const request = await forwardRequest(deps, record, args);
  const routed = await dispatch(deps, message, args, request);
  if (!routed.ok) return routed;
  if ("record" in routed.value) return ok(routed.value.record);
  return store(deps, message, request, routed.value.routing);
}

type Json = Readonly<Record<string, unknown>>;

/** The record as the tool returns it: dates as ISO text. */
function view(record: RoutingRecord): Result<Json, DomainError<string>> {
  const withIso = <T extends { at: Date }>({ at, ...rest }: T) => ({
    ...rest,
    at: at.toISOString(),
  });
  return ok({
    ...withIso(record),
    redirects: record.redirects.map(withIso),
  });
}

export function routeMessageTool(deps: OrchestratorDeps): AnyTool {
  return defineTool({
    name: "route_message",
    description:
      "Record where one user message goes: reply, command, attach (target a change) or shape (target an open Shaping, or give a title). Quote the words you relied on.",
    roles: ["orchestrator"],
    args: routeArgs,
    async run(ctx, args) {
      const routed = await routeMessage(deps, ctx.binding.projectId, args);
      return routed.ok ? view(routed.value) : routed;
    },
  });
}
