import { createHash } from "node:crypto";
import { canonicalContract } from "../domain/contract.ts";
import type { UnitContract } from "../domain/unit.ts";

/** SHA-256 of the canonical contract: covers, scenarios, files, depends and verify only. */
export function sha256Digest(contract: UnitContract): string {
  return createHash("sha256").update(canonicalContract(contract)).digest("hex");
}
