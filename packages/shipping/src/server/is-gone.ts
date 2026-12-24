import type { DomainError, Result } from "@livespec/contracts";
import type { ForgeTarget } from "./ports.ts";

/**
 * Whether the answer `r` about one forge object means that the object is gone. A forge also answers
 * `not-found` after a lost access, so it is gone only while the forge lists the open items of the
 * repository.
 */
export async function isGone(
  { forge, repo }: ForgeTarget,
  r: Result<unknown, DomainError<string>>,
): Promise<boolean> {
  return !r.ok && r.error.code === "not-found" && (await forge.listOpenItems(repo)).ok;
}
