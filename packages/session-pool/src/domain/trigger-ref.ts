import type { EffortTriggerKind } from "@livespec/contracts";

/** A milestone or other effort trigger an Input carries. */
export type TriggerRef = { readonly kind: EffortTriggerKind; readonly id: string };
