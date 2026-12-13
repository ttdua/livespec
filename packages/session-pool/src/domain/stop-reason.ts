export type TurnReason = {
  readonly reason: "completed" | "interrupted" | "failed";
  readonly warning?: string;
};

/** Maps an ACP stop reason to the turn's end reason. */
export function turnReason(stop: string): TurnReason {
  switch (stop) {
    case "end_turn":
      return { reason: "completed" };
    case "max_tokens":
    case "max_turn_requests":
      return { reason: "completed", warning: `turn stopped: ${stop}` };
    case "cancelled":
      return { reason: "interrupted" };
    default:
      return { reason: "failed" };
  }
}
