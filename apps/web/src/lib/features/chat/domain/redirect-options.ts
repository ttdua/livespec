import type { RoutingView } from "./views.ts";

export type RedirectOptionId = "change" | "new-shaping" | "add-shaping" | "answer";

export type RedirectOption = {
  readonly id: RedirectOptionId;
  readonly label: string;
  readonly disabled: boolean;
};

/** The redirect choices of a routed message; the ones equal to its current routing are disabled. */
export function redirectOptions(current: RoutingView): readonly RedirectOption[] {
  const shaping = current.decision === "shape";
  return [
    { id: "change", label: "Send to change…", disabled: false },
    { id: "new-shaping", label: "Open a Shaping", disabled: shaping },
    { id: "add-shaping", label: "Add to Shaping…", disabled: shaping },
    { id: "answer", label: "Just answer", disabled: current.decision === "reply" },
  ];
}
