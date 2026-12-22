import { domainError } from "../../../src/kernel/errors.ts";
import { err, type Async, type Result } from "../../../src/kernel/result.ts";
import type {
  BuildModeDecision,
  BuildModeRequest,
  DeciderErrorCode,
  DeciderPort,
  EffortDecision,
  EffortDecisionRequest,
  ModelScoring,
  ModelScoringRequest,
  SessionDecision,
  SessionDecisionRequest,
} from "../../../src/ports/decider/port.ts";
import {
  validateBuildModeDecision,
  validateEffortDecision,
  validateModelScoring,
  validateSessionDecision,
} from "../../../src/ports/decider/validate.ts";

type Kind = "session" | "effort" | "buildMode" | "scoring";
type Arranged =
  | { kind: "answer"; answer: unknown }
  | { kind: "stall" }
  | { kind: "fail"; code: DeciderErrorCode };

/** Deterministic `DeciderPort`: answers are arranged per kind; nothing sleeps. */
export class ScriptedDecider implements DeciderPort {
  readonly #queues: Record<Kind, Arranged[]> = {
    session: [],
    effort: [],
    buildMode: [],
    scoring: [],
  };
  readonly #requests: unknown[] = [];

  get requests(): readonly unknown[] {
    return [...this.#requests];
  }

  answerNext(kind: Kind, answer: unknown): void {
    this.#queues[kind].push({ kind: "answer", answer });
  }

  stallNext(kind: Kind): void {
    this.#queues[kind].push({ kind: "stall" });
  }

  failNext(kind: Kind, code: DeciderErrorCode): void {
    this.#queues[kind].push({ kind: "fail", code });
  }

  decideSession(r: SessionDecisionRequest): Async<SessionDecision, DeciderErrorCode> {
    return this.#run("session", r, (a) => validateSessionDecision(r, a));
  }

  decideEffort(r: EffortDecisionRequest): Async<EffortDecision, DeciderErrorCode> {
    return this.#run("effort", r, (a) => validateEffortDecision(r, a));
  }

  decideBuildMode(r: BuildModeRequest): Async<BuildModeDecision, DeciderErrorCode> {
    return this.#run("buildMode", r, (a) => validateBuildModeDecision(r, a));
  }

  scoreModel(r: ModelScoringRequest): Async<ModelScoring, DeciderErrorCode> {
    return this.#run("scoring", r, (a) => validateModelScoring(r, a));
  }

  async #run<T>(
    kind: Kind,
    request: unknown,
    validate: (answer: unknown) => Result<T, { code: DeciderErrorCode; message: string }>,
  ): Async<T, DeciderErrorCode> {
    await Promise.resolve();
    this.#requests.push(structuredClone(request));
    const next = this.#queues[kind].shift();
    if (next === undefined) return err(domainError("unavailable", "No decider answer arranged"));
    if (next.kind === "stall") return err(domainError("timeout", "Decider did not answer in time"));
    if (next.kind === "fail") return err(domainError(next.code, "Decider failure arranged"));
    return structuredClone(validate(next.answer));
  }
}
