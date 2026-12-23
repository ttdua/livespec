import type {
  Async,
  ChangeId,
  ProjectId,
  ShapingId,
  Span,
  SpanAttributes,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import type { Actor, Shaping, ShapingErrorCode, ShapingStep } from "../domain/shaping.ts";
import type { ShapingsDb } from "../store/schema.ts";
import { approve } from "./approve.ts";
import * as commands from "./commands.ts";
import type { ShapingsServiceDeps } from "./deps.ts";
import type { StoredSource } from "./ports.ts";
import * as reads from "./reads.ts";

export type { ListedSource, ShapingDetail, ShapingRow } from "./reads.ts";

export type ShapingsService = {
  open(input: unknown, actor: Actor): Async<Shaping, ShapingErrorCode>;
  addSources(id: ShapingId, sources: unknown, actor: Actor): Async<Shaping, ShapingErrorCode>;
  recordRelatedIssues(
    id: ShapingId,
    issues: unknown,
    actor: Actor,
  ): Async<Shaping, ShapingErrorCode>;
  recordFindings(id: ShapingId, findings: unknown, actor: Actor): Async<Shaping, ShapingErrorCode>;
  submitBrief(id: ShapingId, brief: unknown, actor: Actor): Async<Shaping, ShapingErrorCode>;
  recordProgress(id: ShapingId, text: string, actor: Actor): Async<Shaping, ShapingErrorCode>;
  requestChanges(id: ShapingId, note: string, actor: Actor): Async<Shaping, ShapingErrorCode>;
  approve(id: ShapingId, actor: Actor): Async<Shaping, ShapingErrorCode>;
  decline(id: ShapingId, reason: string, actor: Actor): Async<Shaping, ShapingErrorCode>;
  activateQueued(): Promise<readonly ShapingId[]>;
  get(id: ShapingId): Async<reads.ShapingDetail, "shaping-not-found">;
  /** Every stored source version with its sequence number, in order; empty for an unknown id. */
  sources(id: ShapingId): Promise<readonly StoredSource[]>;
  listShapings(projectId: ProjectId): Promise<readonly reads.ShapingRow[]>;
  timeline(id: ShapingId): Promise<readonly ShapingStep[]>;
  shapingsVersion(projectId: ProjectId): Promise<number>;
  changeIssues(projectId: ProjectId): Promise<ReadonlyMap<ChangeId, readonly number[]>>;
};

export function createShapingsService<DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
): ShapingsService {
  /** `shapings.<name>` with `shaping.id`; a refusal sets `error.code`. */
  const command = (
    name: string,
    id: ShapingId,
    run: (span: Span) => Async<Shaping, ShapingErrorCode>,
  ) => traced(deps.tracer, `shapings.${name}`, { "shaping.id": id }, run);
  const read = <T>(name: string, attributes: SpanAttributes, run: () => Promise<T>) =>
    deps.tracer.span(`shapings.${name}`, run, attributes);
  return {
    open: (input, actor) =>
      traced(deps.tracer, "shapings.open", {}, (span) => commands.open(deps, span, input, actor)),
    addSources: (id, sources, actor) =>
      command("addSources", id, (s) => commands.addSources(deps, s, id, sources, actor)),
    recordRelatedIssues: (id, issues, actor) =>
      command("recordRelatedIssues", id, (s) =>
        commands.recordRelatedIssues(deps, s, id, issues, actor),
      ),
    recordFindings: (id, findings, actor) =>
      command("recordFindings", id, (s) => commands.recordFindings(deps, s, id, findings, actor)),
    recordProgress: (id, text, actor) =>
      command("recordProgress", id, (s) => commands.recordProgress(deps, s, id, text, actor)),
    submitBrief: (id, brief, actor) =>
      command("submitBrief", id, (s) => commands.submitBrief(deps, s, id, brief, actor)),
    requestChanges: (id, note, actor) =>
      command("requestChanges", id, (s) => commands.requestChanges(deps, s, id, note, actor)),
    approve: (id, actor) => command("approve", id, (s) => approve(deps, s, id, actor)),
    decline: (id, reason, actor) =>
      command("decline", id, (s) => commands.decline(deps, s, id, reason, actor)),
    activateQueued: () => read("activateQueued", {}, () => commands.activateQueued(deps)),
    get: (id) => read("get", { "shaping.id": id }, () => reads.getShaping(deps, id)),
    listShapings: (projectId) =>
      read("listShapings", { "project.id": projectId }, () => reads.listShapings(deps, projectId)),
    sources: (id) => read("sources", { "shaping.id": id }, () => reads.sources(deps, id)),
    timeline: (id) => read("timeline", { "shaping.id": id }, () => reads.timeline(deps, id)),
    changeIssues: (projectId) =>
      read("changeIssues", { "project.id": projectId }, () => reads.changeIssues(deps, projectId)),
    shapingsVersion: (projectId) =>
      read("shapingsVersion", { "project.id": projectId }, () =>
        reads.shapingsVersion(deps, projectId),
      ),
  };
}
