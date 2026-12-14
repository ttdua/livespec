import type { AgentId, EventId } from "../kernel/ids.ts";
import type { ProjectMode } from "../kernel/values.ts";
import type { DomainEvent, EventType } from "./catalog.ts";

export type TuningParameter = "effort-cuts" | "tier-cuts" | "lower-margin";

export type TuningCause = "tune" | "revert" | "undo" | "user" | "drift";

export type AppEventPayloads = {
  "app.settings-changed": { readonly version: number; readonly changed: readonly string[] };
  "pools.changed": {
    readonly scope: "orchestrator" | "worker";
    readonly agentId?: AgentId;
    readonly modelId?: string;
  };
  "forge.connection-changed": { readonly connectionKey: string };
  "usage.settings-changed": {
    readonly changed: readonly ("priceOverride" | "modelAlias" | "retentionDays")[];
  };
  "decider.tuned": {
    readonly parameter: TuningParameter;
    readonly mode: ProjectMode;
    readonly cause: TuningCause;
    readonly line: string;
  };
};

export type AppEventType = keyof AppEventPayloads;

export type AppEventOf<T extends AppEventType> = {
  readonly id: EventId;
  readonly type: T;
  readonly occurredAt: Date;
  readonly payload: AppEventPayloads[T];
};

export type AppEvent = { [T in AppEventType]: AppEventOf<T> }[AppEventType];

const APP_EVENT_TYPE_KEYS = {
  "app.settings-changed": true,
  "pools.changed": true,
  "forge.connection-changed": true,
  "usage.settings-changed": true,
  "decider.tuned": true,
} as const satisfies Record<AppEventType, true>;

/** Every app event type, in catalog order. */
export const APP_EVENT_TYPES: readonly AppEventType[] = Object.keys(APP_EVENT_TYPE_KEYS).filter(
  (k): k is AppEventType => k in APP_EVENT_TYPE_KEYS,
);

type Disjoint = Extract<AppEventType, EventType> extends never ? true : never;
true satisfies Disjoint;

export type BusEvent = DomainEvent | AppEvent;
