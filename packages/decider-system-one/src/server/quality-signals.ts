import type { DomainError, Result } from "@livespec/contracts";
import type { QualityReport } from "../domain/tuning/types.ts";

/** A time span of quality signals, `from` up to `to`. */
export type QualitySpan = { readonly from: Date; readonly to: Date };

/** Builder quality per effort and tier over a span; read by the tuning guard and the overview. */
export interface QualitySignals {
  builderQuality(span: QualitySpan): Promise<Result<QualityReport, DomainError<"unavailable">>>;
}
