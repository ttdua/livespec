import {
  idOf,
  ok,
  type BuildModeRequest,
  type Effort,
  type DomainError,
  type Logger,
  type ModelCandidate,
  type ModelRef,
  type ModelScoringRequest,
  type Result,
  type Span,
  type SpanAttributes,
  type SessionDecisionRequest,
  type Tracer,
} from "@livespec/contracts";
import type { RulesSessionDecision } from "@livespec/decider";
import {
  InMemoryEventBus,
  ManualClock,
  ScriptedDecider,
  SequentialIdGenerator,
  noopLogger,
} from "@livespec/contracts/fakes";
import type { DeciderPort } from "@livespec/contracts";
import type { DeciderStore } from "../../src/server/ports.ts";
import { createDeciderList } from "../../src/server/decider-list.ts";
import type { DecisionContext } from "../../src/server/types.ts";
import { memoryDeciderStore } from "../fakes/memory-store.ts";
import { entryOf } from "./store-contract.ts";

export const PROJECT = idOf("project", "project-1");
export const CHANGE = idOf("change", "change-a");
export const SESSION = idOf("session", "session-1");
const AGENT = idOf("agent", "pi");

export const ref = (modelId: string): ModelRef => ({ agentId: AGENT, modelId });

export const candidates: readonly ModelCandidate[] = [
  { model: ref("m1"), tier: "deep", scores: { backend: 0.9 }, costPerMTokens: 3 },
  { model: ref("m2"), tier: "basic", scores: { backend: 0.4 }, costPerMTokens: 1 },
  { model: ref("m3"), tier: "broad", scores: { backend: 0.6 } },
];

export function sessionRequest(over: Partial<SessionDecisionRequest> = {}): SessionDecisionRequest {
  return {
    requestId: "req-1",
    role: "implementer",
    needs: [{ tag: "backend", weight: "core" }],
    mode: "standard",
    frontierAllowed: false,
    attempt: 1,
    triedModels: [],
    candidates,
    offeredEfforts: ["low", "high", "xhigh"],
    offeredTiers: ["basic", "broad", "deep"],
    ...over,
  };
}

/** A rules answer for the `decideSession` thunk; `model` defaults to `m2` (basic). */
export function rulesSession(
  over: Partial<RulesSessionDecision> = {},
): Result<RulesSessionDecision, DomainError<"no-candidate">> {
  return ok({
    model: ref("m2"),
    effort: "low",
    reason: "rules",
    rule: "cut",
    requestedTier: "basic",
    effortRule: "work",
    tier: "basic",
    fit: 0.4,
    knowledgeScore: 0.4,
    cutPoints: "seed",
    clamped: false,
    ...over,
  });
}

export const sessionAnswer = { model: ref("m1"), effort: "high", reason: "fits" };

export const buildModeRequest: BuildModeRequest = {
  requestId: "req-b",
  unitId: idOf("unit", "unit-1"),
  difficulty: "medium",
  tags: ["backend"],
  unitCount: 3,
  mainModel: ref("m1"),
  mainContextUsage: 0.4,
};

export const scoringRequest: ModelScoringRequest = { requestId: "req-s", model: ref("m1") };

const SUPPORTED_EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

export function context(over: Partial<DecisionContext> = {}): DecisionContext {
  return {
    projectId: PROJECT,
    changeId: CHANGE,
    sessionId: SESSION,
    mode: "standard",
    riskSignals: [],
    supportedEfforts: SUPPORTED_EFFORTS,
    sessionKind: "main",
    breaksCache: false,
    triggers: [{ kind: "phase", id: "m-1", text: "phase done" }],
    current: "medium",
    highest: "max",
    ...over,
  };
}

export type Span1 = { name: string; attributes: Record<string, string | number | boolean> };

export function recordingTracer(): Tracer & { spans: Span1[] } {
  const spans: Span1[] = [];
  return {
    spans,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: Span1 = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (k, v) => {
          rec.attributes[k] = v;
        },
        recordError: () => {},
      });
    },
  };
}

export type LogLine = { level: string; msg: string; fields?: unknown };

export function recordingLogger(): Logger & { lines: LogLine[] } {
  const lines: LogLine[] = [];
  const log = (level: string) => (msg: string, fields?: unknown) => {
    lines.push({ level, msg, fields });
  };
  const logger: Logger & { lines: LogLine[] } = {
    ...noopLogger,
    lines,
    debug: log("debug"),
    info: log("info"),
    warn: log("warn"),
    error: log("error"),
    child: () => logger,
  };
  return logger;
}

export type KitOptions = {
  store?: DeciderStore;
  entryIds?: readonly string[];
  random?: (n: number) => number;
  /** Share across restarts so record ids stay unique. */
  ids?: SequentialIdGenerator;
  /** Used instead of the scripted decider for an entry when given. */
  port?: (entryId: string) => DeciderPort;
};

/** A decider list over scripted deciders (one per entry id), an in-memory bus and fakes. */
export async function buildKit(options: KitOptions = {}) {
  const store = options.store ?? memoryDeciderStore();
  await store.seed();
  const ids = options.entryIds ?? ["A", "B", "C"];
  const deciders: Record<string, ScriptedDecider> = {};
  for (const [i, id] of ids.entries()) {
    deciders[id] = new ScriptedDecider();
    await store.insertEntry(entryOf(id, i));
  }
  const bus = new InMemoryEventBus();
  const clock = new ManualClock(new Date("2026-12-11T10:00:00Z"));
  const tracer = recordingTracer();
  const logger = recordingLogger();
  const list = createDeciderList({
    store,
    ports: (entry) => options.port?.(entry.id) ?? deciders[entry.id] ?? new ScriptedDecider(),
    random: options.random ?? (() => 0),
    clock,
    ids: options.ids ?? new SequentialIdGenerator(),
    bus,
    logger,
    tracer,
  });
  const decider = (id: string): ScriptedDecider => {
    const found = deciders[id];
    if (found === undefined) throw new Error(`no scripted decider for entry ${id}`);
    return found;
  };
  return { list, store, deciders, decider, bus, clock, tracer, logger };
}
