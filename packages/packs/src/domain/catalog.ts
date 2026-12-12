import type { PhaseKind } from "@livespec/contracts";

export const CHECK_CATALOG = {
  "spec-format": ["specify"],
  "capabilities-match-diff": ["specify"],
  "product-impact": ["specify", "review"],
  "glossary-terms": ["specify", "review"],
  "behavior-change": ["specify", "review"],
  "units-format": ["plan"],
  coverage: ["plan"],
  "unit-classification": ["plan"],
  "verify-red-on-base": ["plan"],
  "size-limits": ["plan"],
  "review-clean": ["review"],
  "durable-docs": ["ship"],
} as const satisfies Readonly<Record<string, readonly PhaseKind[]>>;

export type CheckName = keyof typeof CHECK_CATALOG;

export const isCheckName = (v: unknown): v is CheckName =>
  typeof v === "string" && Object.hasOwn(CHECK_CATALOG, v);

export function checkAllowedIn(name: CheckName, kind: PhaseKind): boolean {
  const allowed: readonly PhaseKind[] = CHECK_CATALOG[name];
  return allowed.includes(kind);
}
