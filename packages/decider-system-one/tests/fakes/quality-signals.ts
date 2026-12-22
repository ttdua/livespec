import { domainError, err, ok } from "@livespec/contracts";
import type { QualityReport } from "../../src/domain/tuning/types.ts";
import type { QualitySignals, QualitySpan } from "../../src/server/quality-signals.ts";

const EMPTY: QualityReport = { byEffort: [], byTier: [], stuckCount: 0, cacheLossesByModel: [] };

/** In-memory `QualitySignals`: returns the report last `set`, or `unavailable` after `fail()`. */
export class InMemoryQualitySignals implements QualitySignals {
  readonly calls: QualitySpan[] = [];
  #report: QualityReport = EMPTY;
  #failing = false;

  /** Answers every later read with `report`; clears a `fail()`. */
  set(report: QualityReport): void {
    this.#report = structuredClone(report);
    this.#failing = false;
  }

  /** Every later read fails with `unavailable` until `set` is called. */
  fail(): void {
    this.#failing = true;
  }

  async builderQuality(span: QualitySpan) {
    this.calls.push(span);
    if (this.#failing) return err(domainError("unavailable", "quality signals unavailable"));
    return ok(structuredClone(this.#report));
  }
}
