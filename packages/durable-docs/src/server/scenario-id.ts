import { createHash } from "node:crypto";
import type { DocId } from "@livespec/contracts";

const DIGEST_HEX_LENGTH = 16;

/**
 * Reference id of a scenario: `<requirementId>:<digest>`, the digest being the first
 * 16 hexadecimal characters of the SHA-256 of `name` in UTF-8.
 */
export function scenarioReferenceId(requirementId: DocId, name: string): string {
  const digest = createHash("sha256").update(name, "utf8").digest("hex");
  return `${requirementId}:${digest.slice(0, DIGEST_HEX_LENGTH)}`;
}
