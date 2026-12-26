import { createHash } from "node:crypto";

const HASH_LENGTH = 16;

/** The first 16 hexadecimal characters of the SHA-256 of `text`. */
export const shortHash = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, HASH_LENGTH);
