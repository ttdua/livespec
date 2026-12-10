import type { Clock, EventBus, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { PriceCatalog } from "../domain/prices.ts";
import type { UsageTables } from "../store/index.ts";

export type UsageDeps = {
  readonly db: Kysely<OutboxTables & UsageTables>;
  readonly catalog: PriceCatalog;
  readonly clock: Clock;
  readonly bus: EventBus;
  readonly ids: IdGenerator;
  readonly logger: Logger;
  readonly tracer: Tracer;
};
