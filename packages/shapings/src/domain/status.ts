import type { Shaping, ShapingStatus } from "./shaping.ts";

export type StatusFacts = Readonly<{ findings: number; pending: boolean }>;

export function deriveShapingStatus(shaping: Shaping, facts: StatusFacts): ShapingStatus {
  const { state } = shaping;
  if (state.stage !== "active") return state.stage;
  if (state.review !== undefined || facts.pending) return "waiting-for-you";
  return facts.findings > 0 ? "discussing" : "investigating";
}
