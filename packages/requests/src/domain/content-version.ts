import type { EvidenceResolution } from "./request.ts";

export function contentVersion(
  revision: number,
  resolutions: readonly EvidenceResolution[],
): string {
  return `${revision}|${resolutions
    .filter((r) => r.reference.kind !== "change" && r.reference.kind !== "session")
    .map((r) => {
      const v = r.status === "missing" ? "missing" : (r.currentVersion ?? r.reference.version);
      return `${r.reference.kind}/${r.reference.id}@${v}`;
    })
    .join(",")}`;
}
