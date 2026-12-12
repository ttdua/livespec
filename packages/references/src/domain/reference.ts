import { domainError, err, ok, parseId } from "@livespec/contracts";
import type { DomainError, Result } from "@livespec/contracts";
import { REFERENCE_KINDS, type ReferenceKind } from "./kinds.ts";

export type Reference = Readonly<{ kind: ReferenceKind; id: string; version: number }>;

const PARSE = /^ref:([a-z-]+)\/([^@\s]+)@([1-9]\d*)$/;
const EXTRA_ESCAPES: Readonly<Record<string, string>> = {
  "!": "%21",
  "'": "%27",
  "(": "%28",
  ")": "%29",
  "*": "%2A",
};

function encodeId(id: string): string {
  let encoded: string;
  try {
    encoded = encodeURIComponent(id);
  } catch {
    throw new Error("invalid reference id");
  }
  return encoded.replace(/[!'()*]/g, (c) => EXTRA_ESCAPES[c] ?? c);
}

export function formatReference(ref: Reference): string {
  return `ref:${ref.kind}/${encodeId(ref.id)}@${ref.version}`;
}

function invalid(text: string): Result<never, DomainError<"invalid-reference">> {
  return err(domainError("invalid-reference", "invalid reference", { text }));
}

export function parseReference(text: string): Result<Reference, DomainError<"invalid-reference">> {
  const m = PARSE.exec(text);
  if (m === null) return invalid(text);
  const [, kindText, idText, versionText] = m;
  const kind = REFERENCE_KINDS.find((k) => k === kindText);
  if (kind === undefined || idText === undefined) return invalid(text);
  let id: string;
  try {
    id = decodeURIComponent(idText);
  } catch {
    return invalid(text);
  }
  if (!parseId("change", id).ok) return invalid(text);
  const version = Number(versionText);
  if (!Number.isSafeInteger(version)) return invalid(text);
  return ok({ kind, id, version });
}
