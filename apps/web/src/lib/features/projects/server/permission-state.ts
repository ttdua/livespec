import type { ForgeRepository } from "@livespec/contracts";

export type PermissionState = {
  readonly selectable: boolean;
  readonly missing: readonly ("push" | "issues")[];
};

/** A repository can be picked only when the connection can push and write issues. */
export function permissionState(r: ForgeRepository): PermissionState {
  const missing = (["push", "issues"] as const).filter((p) => !r.permissions[p]);
  return { selectable: missing.length === 0, missing };
}
