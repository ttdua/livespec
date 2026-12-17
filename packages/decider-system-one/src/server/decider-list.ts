import { createAskEntries } from "./ask-entries.ts";
import { createDecisionRecorder } from "./decision-events.ts";
import { createDecisions } from "./decisions.ts";
import { createEffortDecision } from "./effort-decision.ts";
import { createEntryManagement } from "./entry-management.ts";
import { createSessionDecision } from "./session-decision.ts";
import { createReads } from "./reads.ts";
import { createSerial } from "./serial.ts";
import { createStartReserver } from "./start.ts";
import type { DeciderList, DeciderListDeps } from "./types.ts";

export function createDeciderList(deps: DeciderListDeps): DeciderList {
  const { store, ports, random, logger, tracer } = deps;
  const serial = createSerial();
  const reserveStart = createStartReserver({ store, serial, random });
  const ask = createAskEntries({ reserveStart, ports, logger });
  const recorder = createDecisionRecorder(deps);
  const decisions = createDecisions({ ask, recorder, tracer });
  const decideEffort = createEffortDecision({ store, ask, recorder, tracer, logger });
  const decideSession = createSessionDecision({ store, ask, recorder, tracer, logger });
  return {
    decideSession,
    decideBuildMode: decisions.buildMode,
    scoreModel: decisions.scoring,
    decideEffort,
    ...createReads(store),
    ...createEntryManagement({ store, serial, tracer }),
  };
}
