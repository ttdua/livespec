export type { ShipProblem, ShipStep, ShippedPull, Shipment } from "./domain/shipment.ts";
export {
  abandoned,
  approvedAgain,
  beginMerge,
  beginPublish,
  failed,
  forgetMerged,
  mergeEnded,
  merged,
  published,
  readPull,
  recordHead,
  unrecorded,
} from "./domain/transitions.ts";
export { checksVerdict, NO_CHECKS_AFTER_MS, type ChecksVerdict } from "./domain/merge-checks.ts";
export { pullText, type PullText } from "./domain/pull-text.ts";
export { nextReadAt, READ_FAST_MS, READ_SLOW_MS } from "./domain/schedule.ts";
export { createChangeQueue, type ChangeQueue } from "./server/change-queue.ts";
export type { ShipInUnitDeps, ShipmentUnit, ShippingDeps } from "./server/deps.ts";
export {
  createShippingService,
  type MergeRequest,
  type ShipErrorCode,
  type ShippingService,
} from "./server/shipping-service.ts";
export { createShippingWatcher, SYNC_INTERVAL_MS, type ShippingWatcher } from "./server/watcher.ts";
export type {
  ForgeTarget,
  ShipChange,
  ShipChanges,
  ShipDocs,
  ShipForge,
  ShipGates,
  ShipIssueLinks,
  ShipRepo,
  ShipmentRepository,
  ShipmentRepositoryFactory,
} from "./server/ports.ts";
export {
  shippingMigrations,
  sqliteShipmentRepositories,
  type ShipmentTable,
  type ShippingTables,
} from "./store/index.ts";
