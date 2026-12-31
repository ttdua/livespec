import { domainError, err, isRecord } from "@livespec/contracts";
import type { PortError } from "../shaping-ports.ts";

const strings = (x: unknown): readonly string[] =>
  Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];

function issuePairs(x: unknown): readonly string[] {
  if (!Array.isArray(x)) return [];
  return x.flatMap((i: unknown) =>
    isRecord(i) && typeof i.path === "string" && typeof i.message === "string"
      ? [`${i.path}: ${i.message}`]
      : [],
  );
}

function findingPairs(x: unknown): readonly string[] {
  if (!Array.isArray(x)) return [];
  return x.flatMap((f: unknown) =>
    isRecord(f) && typeof f.id === "string" && typeof f.title === "string"
      ? [`${f.id}: ${f.title}`]
      : [],
  );
}

/** `message: reason; …`: issues, missing fields, unresolved references or open findings. */
export function issueMessage(error: PortError): string {
  const d = error.details ?? {};
  const parts = [
    ...issuePairs(d["issues"]),
    ...strings(d["missing"]),
    ...strings(d["references"]),
    ...findingPairs(d["findings"]),
  ];
  return parts.length === 0 ? error.message : `${error.message}: ${parts.join("; ")}`;
}

export const failed = (error: PortError) => err(domainError(error.code, issueMessage(error)));
