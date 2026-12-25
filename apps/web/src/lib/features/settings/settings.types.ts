/** Types of the view services the components render; the services themselves stay server-only. */
export type { AppConfigFields } from "./server/app-config.service.ts";
export type { ProjectSettingsView } from "./server/project-settings.service.ts";
export type { ModelView, WorkerPoolView, WorkerRuntimeView } from "./server/worker-pool.service.ts";

/** A failed effect of the outbox as the `App` tab lists it. */
export interface FailedEffectView {
  readonly id: number;
  readonly kind: string;
  readonly idempotencyKey: string;
  readonly lastError: string;
  /** ISO time of the failure. */
  readonly failedAt: string;
}
