import { createHash } from "node:crypto";

const DIGEST_LENGTH = 16;

/** A fixed-length digest of a canonical version string, so the version stays small (design D8). */
export function digestOf(canonical: string): string {
  return createHash("sha256").update(canonical).digest("hex").slice(0, DIGEST_LENGTH);
}
