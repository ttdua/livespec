import { OUTPUT_TAIL_BYTES, redactAndTail } from "@livespec/contracts";

const encoder = new TextEncoder();

/** Bounded raw tail of a command's output; redaction happens on read so split secrets are caught. */
export class OutputBuffer {
  #raw = new Uint8Array(0);
  readonly #keep: number;

  constructor(
    private readonly secrets: readonly string[],
    private readonly maxBytes: number = OUTPUT_TAIL_BYTES,
  ) {
    const longest = Math.max(0, ...secrets.map((secret) => encoder.encode(secret).length));
    this.#keep = maxBytes + longest;
  }

  get retainedBytes(): number {
    return this.#raw.length;
  }

  append(chunk: Uint8Array): void {
    const joined = new Uint8Array(this.#raw.length + chunk.length);
    joined.set(this.#raw);
    joined.set(chunk, this.#raw.length);
    let start = Math.max(0, joined.length - this.#keep);
    // Do not start inside a multi-byte character.
    while (start < joined.length && ((joined[start] ?? 0) & 0b11000000) === 0b10000000) start++;
    this.#raw = joined.slice(start);
  }

  tail(): string {
    return redactAndTail(new TextDecoder().decode(this.#raw), this.secrets, this.maxBytes);
  }
}
