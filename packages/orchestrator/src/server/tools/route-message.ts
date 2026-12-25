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
import { isOpen } from "../../domain/clarification.ts";
import { parseTarget } from "../../domain/target.ts";
import type { ChatMessage } from "../../domain/message.ts";
import { latestQuestion } from "../claim.ts";
import type { OrchestratorDeps } from "../deps.ts";
import type { ForwardRouting } from "../forward.ts";
import { chipsHold } from "../named-issues.ts";
import type { ServiceErrorCode } from "../ports.ts";
import { withSettledMessage } from "../settled-message.ts";
import { routingRequest, storeRouting } from "../store-routing.ts";
import { SHAPING_TITLE_MAX } from "./open-shaping.ts";
import { attachRouting } from "./route-attach.ts";
import type { RouteOutcome } from "./route-outcome.ts";
import { shapeRouting } from "./route-shape.ts";
import { issueList, messageIdArg, text } from "./schemas.ts";
import { answerTyped, quotedMessage } from "./typed-answer.ts";

const tagList = v.pipe(
  v.array(v.picklist(CAPABILITY_TAGS)),
  v.check((tags) => new Set(tags).size === tags.length, "must not repeat a tag"),
);

const routeArgs = v.strictObject({
  messageId: messageIdArg,
  decision: v.picklist(["reply", "command", "attach", "shape"]),
  reason: text(500),
  evidence: v.pipe(v.array(text(500)), v.minLength(1), v.maxLength(10)),
  target: v.optional(text(400)),
  title: v.optional(text(SHAPING_TITLE_MAX)),
  issues: v.optional(issueList),
  tags: v.optional(tagList),
  answeredBy: v.optional(messageIdArg),
});
type RouteArgs = v.InferOutput<typeof routeArgs>;

const fail = (code: ServiceErrorCode, message: string) => err(domainError(code, message));

/** A left out list is the same as any; a given one must hold the stored numbers. */
function sameIssues(current: Routing, given: readonly number[] | undefined): boolean {
  if (given === undefined) return true;
  const stored = current.issues;
  return stored?.length === given.length && given.every((issue) => stored.includes(issue));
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

/**
 * Routes a user message once. While a question about it is open, only a typed answer (`answeredBy`)
 * routes it, as a redirect that settles the question. A message marked handed back gets a redirect
 * (even to the same decision); any other routed message answers `ok` with its record for the same
 * decision, target and named issues (a replay), else `already-routed`.
 */
export function routeMessage(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  args: RouteArgs,
): Async<RoutingRecord, ServiceErrorCode> {
  return withSettledMessage(deps, projectId, args.messageId, (message) =>
    routeSettled(deps, message, args),
  );
}

async function routeSettled(
  deps: OrchestratorDeps,
  message: ChatMessage,
  args: RouteArgs,
): Async<RoutingRecord, ServiceErrorCode> {
  const { projectId } = message;
  const question = await latestQuestion(deps, message);
  const quoted = await quotedMessage(deps, message, question, args.answeredBy);
  if (!quoted.ok) return quoted;
  const missing = args.evidence.find((quote) => !quoted.value.text.includes(quote));
  if (missing !== undefined) {
    return fail("invalid-routing", "evidence must quote the message text");
  }
  if (args.issues !== undefined && !chipsHold(message, args.issues)) {
    return fail("invalid-routing", "issues must be issue chips of the message");
  }
  const existing = await deps.routing.get(projectId, message.id);
  if (!existing.ok && existing.error.code === "store-failed") return existing;
  const record = existing.ok ? existing.value : undefined;
  if (record !== undefined && question !== undefined && isOpen(question.question, record)) {
    return args.answeredBy === undefined
      ? fail("already-routed", `message ${message.id} waits for the user's answer`)
      : answerTyped(deps, message, record, question, args);
  }
  const handedBack =
    record !== undefined &&
    (await deps.chat.isHandedBack(projectId, message.id, routingAttempt(record)));
  const unrouted = record === undefined || handedBack;
  if (unrouted && args.answeredBy !== undefined) {
    return fail("invalid-routing", "answeredBy needs an open question");
  }
  if (!unrouted) {
    return (await sameRouting(deps, message, record.current, args))
      ? ok(record)
      : fail("already-routed", `message ${message.id} is already routed`);
  }
  const request = await routingRequest(deps, record, args);
  const routed = await dispatch(deps, message, args, request);
  if (!routed.ok) return routed;
  if ("record" in routed.value) return ok(routed.value.record);
  return storeRouting(deps, message, request, routed.value.routing);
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
      "Record where one user message goes: reply, command, attach (target a change) or shape (target an open Shaping, or give a title). Quote the words you relied on. When the user typed the answer to your question, give its id as answeredBy and quote that message.",
    roles: ["orchestrator"],
    args: routeArgs,
    async run(ctx, args) {
      const routed = await routeMessage(deps, ctx.binding.projectId, args);
      return routed.ok ? view(routed.value) : routed;
    },
  });
}
