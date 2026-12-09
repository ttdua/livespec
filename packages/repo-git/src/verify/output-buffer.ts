import { OUTPUT_TAIL_BYTES, redactAndTail } from "@livespec/contracts";

const encoder = new TextEncoder();

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Bounded raw tail of a command's output; redaction happens on read so split secrets are caught. */
export class OutputBuffer {
  #raw = new Uint8Array(0);
  #trimmed = false;
  readonly #keep: number;
  readonly #longestChars: number;
  readonly #pattern: RegExp | null;

  constructor(
    private readonly secrets: readonly string[],
    private readonly maxBytes: number = OUTPUT_TAIL_BYTES,
  ) {
    const live = secrets.filter((secret) => secret.length > 0);
    const longest = Math.max(0, ...live.map((secret) => encoder.encode(secret).length));
    this.#longestChars = Math.max(0, ...live.map((secret) => secret.length));
    // Slack on both sides: the cut can shorten the window, and the head is dropped before reading.
    this.#keep = maxBytes + 2 * longest;
    this.#pattern =
      live.length === 0
        ? null
        : new RegExp(
            [...live]
              .sort((a, b) => b.length - a.length)
              .map(escapeRegExp)
              .join("|"),
            "g",
          );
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
    if (start > 0) this.#trimmed = true;
    this.#raw = joined.slice(start);
  }

  tail(): string {
    const text = new TextDecoder().decode(this.#raw);
    const visible = this.#trimmed ? text.slice(this.#safeStart(text)) : text;
    return redactAndTail(visible, this.secrets, this.maxBytes);
  }

  /** Start of the text that cannot hold the leading fragment of a secret cut by the trim. */
  #safeStart(text: string): number {
    let cut = this.#longestChars;
    if (this.#pattern === null) return cut;
    for (const match of text.matchAll(this.#pattern)) {
      const end = match.index + match[0].length;
      if (match.index < cut && end > cut) cut = end;
    }
    return cut;
  }
}
