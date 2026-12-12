import type { Tracer } from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { Clock } from "../clock";
import type { BackoffPolicy } from "./backoff";
import {
  claimNextDue,
  markDone,
  recordFailure,
  resetFailed,
  resetRunning,
  type ClaimedEffect,
} from "./effect-queue";
import type { OutboxTables } from "./schema";

/** An effect handed to its handler. */
export interface EffectToRun {
  readonly id: number;
  readonly kind: string;
  readonly idempotencyKey: string;
  readonly payload: unknown;
}

/**
 * Performs one effect. Delivery is at-least-once: pass `idempotencyKey` to the
 * external system and validate `payload` before use.
 */
export type EffectHandler = (effect: EffectToRun) => Promise<void>;

/** An effect that reached `failed` after `MAX_CONSECUTIVE_FAILURES` attempts in a row. */
export interface FailedEffect {
  readonly id: number;
  readonly kind: string;
  readonly idempotencyKey: string;
  readonly lastError: string;
}

export interface EffectRunnerOptions {
  readonly db: Kysely<OutboxTables>;
  readonly handlers: Readonly<Record<string, EffectHandler>>;
  readonly clock: Clock;
  readonly backoff: BackoffPolicy;
  readonly onFailed: (effect: FailedEffect) => void;
  /** Wraps each handler attempt in an `outbox.effect` span when set. */
  readonly tracer?: Tracer;
}

export interface EffectRunner {
  recover(): Promise<number>;
  /**
   * Runs every due effect. A database error after the handler returns leaves the
   * effect `running` until the next `recover` (at-least-once delivery).
   */
  runDue(): Promise<number>;
  retryFailed(id: number): Promise<boolean>;
}

const EMPTY_MESSAGE = "Effect handler failed without a message";

function failureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message === "" ? EMPTY_MESSAGE : message;
}

export function createEffectRunner(options: EffectRunnerOptions): EffectRunner {
  const { db, handlers, clock, backoff, onFailed, tracer } = options;
  const nowMs = (): number => clock.now().getTime();

  async function perform(effect: ClaimedEffect): Promise<void> {
    const handler = Object.hasOwn(handlers, effect.kind) ? handlers[effect.kind] : undefined;
    if (handler === undefined) {
      throw new Error(`No effect handler registered for kind "${effect.kind}"`);
    }
    const run = (): Promise<void> => {
      const payload: unknown = JSON.parse(effect.payload);
      return handler({
        id: effect.id,
        kind: effect.kind,
        idempotencyKey: effect.idempotencyKey,
        payload,
      });
    };
    if (tracer === undefined) {
      await run();
      return;
    }
    await tracer.span(
      "outbox.effect",
      async (span) => {
        try {
          await run();
        } catch (error) {
          span.recordError(error);
          throw error;
        }
      },
      { "effect.id": effect.id, "effect.kind": effect.kind },
    );
  }

  async function attempt(effect: ClaimedEffect): Promise<void> {
    try {
      await perform(effect);
    } catch (error) {
      const message = failureMessage(error);
      const outcome = await recordFailure(db, effect.id, message, nowMs(), backoff);
      if (outcome.failed) {
        onFailed({
          id: effect.id,
          kind: effect.kind,
          idempotencyKey: effect.idempotencyKey,
          lastError: message,
        });
      }
      return;
    }
    await markDone(db, effect.id, nowMs());
  }

  return {
    recover: () => resetRunning(db, nowMs()),
    retryFailed: (id) => resetFailed(db, id, nowMs()),
    async runDue() {
      let attempts = 0;
      for (
        let next = await claimNextDue(db, nowMs());
        next;
        next = await claimNextDue(db, nowMs())
      ) {
        attempts++;
        await attempt(next);
      }
      return attempts;
    },
  };
}
