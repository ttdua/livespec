export type ClosePlan = { kind: "back"; steps: number } | { kind: "replace" } | { kind: "none" };

/**
 * Plans closing everything above `index` (`-1` closes all). History goes back only
 * when every closing entry was pushed in this tab (`steps <= pushed`).
 */
export function planClose(length: number, index: number, pushed: number): ClosePlan {
  const steps = length - 1 - index;
  if (steps <= 0) return { kind: "none" };
  return steps <= pushed ? { kind: "back", steps } : { kind: "replace" };
}
