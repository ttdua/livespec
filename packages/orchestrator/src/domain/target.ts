import { parseId } from "@livespec/contracts";

export type TargetKind = "change" | "shaping";
export type Target = Readonly<{ kind: TargetKind; id: string }>;

// Shapings have no reference kind in `@livespec/references`, so a target is parsed here.
const TARGET = /^ref:(change|shaping)\/([^@\s]+)@[1-9]\d*$/;

/** Parses a change or Shaping reference text (`ref:change/<id>@<n>`); `undefined` when it is neither. */
export function parseTarget(text: string): Target | undefined {
  const match = TARGET.exec(text);
  const kind = match?.[1];
  const raw = match?.[2];
  if ((kind !== "change" && kind !== "shaping") || raw === undefined) return undefined;
  let id: string;
  try {
    id = decodeURIComponent(raw);
  } catch {
    return undefined;
  }
  return parseId(kind, id).ok ? { kind, id } : undefined;
}
