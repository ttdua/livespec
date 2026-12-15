import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";

export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 100;

const BASE64URL = /^[A-Za-z0-9_-]+$/;
const PAYLOAD = /^seq:([1-9]\d*)$/;

/** Opaque cursor for "messages older than `seq`". */
export function encodeCursor(seq: number): string {
  return btoa(`seq:${seq}`).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function decodeCursor(text: string): Result<number, DomainError<"invalid-cursor">> {
  const invalid = err(domainError("invalid-cursor", "cursor does not decode"));
  if (!BASE64URL.test(text)) return invalid;
  let payload: string;
  try {
    payload = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  } catch {
    return invalid;
  }
  const match = PAYLOAD.exec(payload);
  const seq = match === null ? NaN : Number(match[1]);
  return Number.isSafeInteger(seq) && encodeCursor(seq) === text ? ok(seq) : invalid;
}

export function pageLimit(raw: number | undefined): Result<number, DomainError<"invalid-page">> {
  if (raw === undefined) return ok(DEFAULT_PAGE_LIMIT);
  if (Number.isInteger(raw) && raw >= 1 && raw <= MAX_PAGE_LIMIT) return ok(raw);
  return err(domainError("invalid-page", `limit must be 1 to ${MAX_PAGE_LIMIT}`));
}
