const BEARER = /^bearer +(\S+)$/i;

/** Extracts the token of an `Authorization: Bearer <token>` header, or `undefined`. */
export function parseBearer(header: string | null): string | undefined {
  return header === null ? undefined : BEARER.exec(header)?.[1];
}
