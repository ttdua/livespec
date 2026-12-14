import type { Clock, EventBus, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import type { DeciderStore } from "./ports.ts";
import type { QualitySignals } from "./quality-signals.ts";

export type TuningServiceDeps = {
  readonly store: DeciderStore;
  readonly quality: QualitySignals;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
};
