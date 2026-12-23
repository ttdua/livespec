import type { EventBus, ProjectMode, SessionRole } from "@livespec/contracts";
import { InMemoryEventBus, ManualClock, SequentialIdGenerator } from "@livespec/contracts/fakes";
import { memoryDeciderStore } from "../fakes/memory-store.ts";
import { InMemoryQualitySignals } from "../fakes/quality-signals.ts";
import type { QualityReport } from "../../src/domain/tuning/types.ts";
import type { DeciderStore } from "../../src/server/ports.ts";
import { createTuningService } from "../../src/server/tuning.ts";
import { recordingLogger, recordingTracer } from "./service-kit.ts";
import { sessionRecord } from "./tuning-records.ts";

export type TuningKitOptions = { store?: DeciderStore; bus?: EventBus };

/** Quality where every effort and tier level has 30 units, 80% green and 1.2 rounds. */
export function quality(green = 0.8, rounds = 1.2): QualityReport {
  const group = { units: 30, firstAttemptGreenRate: green, roundsPerUnit: rounds };
  return {
    byEffort: (["low", "medium", "high", "xhigh"] as const).map((key) => ({ key, ...group })),
    byTier: (["basic", "broad", "deep", "frontier"] as const).map((key) => ({ key, ...group })),
    stuckCount: 0,
    cacheLossesByModel: [],
  };
}

/** A tuning service over a seeded in-memory store, a manual clock and recording fakes. */
export async function tuningKit(options: TuningKitOptions = {}) {
  const store = options.store ?? memoryDeciderStore();
  await store.seed();
  const bus = options.bus ?? new InMemoryEventBus();
  const clock = new ManualClock(new Date("2026-06-01T00:00:00Z"));
  const signals = new InMemoryQualitySignals();
  const logger = recordingLogger();
  const tracer = recordingTracer();
  const ids = new SequentialIdGenerator();
  const service = createTuningService({ store, quality: signals, clock, ids, bus, logger, tracer });

  /** Records one session decision per score after the clock, then moves the clock past them. */
  async function add(
    mode: ProjectMode,
    scores: { effort?: readonly number[]; tier?: readonly number[]; role?: SessionRole },
  ): Promise<void> {
    const count = Math.max(scores.effort?.length ?? 0, scores.tier?.length ?? 0);
    const start = clock.now().getTime();
    for (let k = 0; k < count; k++) {
      const effortScore = scores.effort?.[k];
      const tierScore = scores.tier?.[k];
      await store.insertDecision(
        sessionRecord({
          mode,
          at: new Date(start + (k + 1) * 1000),
          ...(scores.role === undefined ? {} : { role: scores.role }),
          ...(effortScore === undefined ? {} : { effortScore }),
          ...(tierScore === undefined ? {} : { tierScore }),
        }),
      );
    }
    clock.set(new Date(start + (count + 1) * 1000));
  }

  const warnings = (msg: string) => logger.lines.filter((l) => l.level === "warn" && l.msg === msg);

  return { service, store, bus, clock, quality: signals, logger, tracer, ids, add, warnings };
}
