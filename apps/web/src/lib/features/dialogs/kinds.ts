import type { DialogKind } from "./dialog-kind.ts";

// Static registration code, not user data: filled once at startup.
const kinds = new Map<string, DialogKind>();

export function registerDialogKinds(list: readonly DialogKind[]): void {
  for (const k of list) {
    if (kinds.has(k.kind)) throw new Error(`dialog kind already registered: ${k.kind}`);
    kinds.set(k.kind, k);
  }
}

export function dialogKind(kind: string): DialogKind | undefined {
  return kinds.get(kind);
}
