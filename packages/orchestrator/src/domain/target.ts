import { parseReference } from "@livespec/references";

export type TargetKind = "change" | "shaping";
export type Target = Readonly<{ kind: TargetKind; id: string }>;

/** Parses a change or Shaping reference text (`ref:change/<id>@<n>`); `undefined` when it is neither. */
export function parseTarget(text: string): Target | undefined {
  const parsed = parseReference(text);
  if (!parsed.ok) return undefined;
  const { kind, id } = parsed.value;
  return kind === "change" || kind === "shaping" ? { kind, id } : undefined;
}
