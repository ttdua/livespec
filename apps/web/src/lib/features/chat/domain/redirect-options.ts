import type { RoutingView } from "./views.ts";

export type RedirectOptionId = "change" | "new-shaping" | "add-shaping" | "answer";

export type RedirectOption = {
  readonly id: RedirectOptionId;
  readonly label: string;
  readonly disabled: boolean;
};

/**
 * The redirect choices of a routed message; the ones equal to its current routing are disabled,
 * except `Just answer` while the question about it is `waiting`.
 */
export function redirectOptions(current: RoutingView, waiting = false): readonly RedirectOption[] {
  const shaping = current.decision === "shape";
  return [
    { id: "change", label: "Send to change…", disabled: false },
    { id: "new-shaping", label: "Open a Shaping", disabled: shaping },
    { id: "add-shaping", label: "Add to Shaping…", disabled: shaping },
    { id: "answer", label: "Just answer", disabled: !waiting && current.decision === "reply" },
  ];
}
