import { isDataFile } from "./profile.ts";

export const RISK_SIGNALS = ["migration"] as const;

export type RiskSignal = (typeof RISK_SIGNALS)[number];

export const RISK_SIGNAL_MEANINGS: Readonly<Record<RiskSignal, string>> = {
  migration:
    "changes a database schema or data migration; applied when released, and reverting the code does not undo it",
};

const SIGNAL_RULES: Readonly<Record<RiskSignal, (file: string) => boolean>> = {
  migration: isDataFile,
};

/** Signals derived from unit file paths: distinct, `RISK_SIGNALS` order. */
export function riskSignalsOf(files: readonly string[]): readonly RiskSignal[] {
  return RISK_SIGNALS.filter((signal) => files.some(SIGNAL_RULES[signal]));
}

/** Keeps the known signal names once, in `RISK_SIGNALS` order; drops the rest. */
export function knownSignals(names: readonly string[]): readonly RiskSignal[] {
  return RISK_SIGNALS.filter((signal) => names.includes(signal));
}
