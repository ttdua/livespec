import type { Reference } from "@livespec/references";
import type { BriefingClaim, EvidenceResolution } from "./request.ts";

export type SupportedClaim = BriefingClaim & { support: "supported" | "unsupported" };

const key = (r: Reference) => `${r.kind}/${r.id}@${r.version}`;

export function claimSupport(
  claims: readonly BriefingClaim[],
  resolutions: readonly EvidenceResolution[],
): readonly SupportedClaim[] {
  const resolved = new Set(
    resolutions.filter((r) => r.status !== "missing").map((r) => key(r.reference)),
  );
  return claims.map((c) => ({
    ...c,
    support:
      c.evidence.length > 0 && c.evidence.every((r) => resolved.has(key(r)))
        ? "supported"
        : "unsupported",
  }));
}
