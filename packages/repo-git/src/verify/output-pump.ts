import type { OutputBuffer } from "./output-buffer.ts";

/** Reads a child's stdout into an `OutputBuffer`; stops cleanly once closed. */
export class OutputPump {
  #closed = false;
  readonly #reader: ReadableStreamDefaultReader<Uint8Array>;

  constructor(
    stream: ReadableStream<Uint8Array>,
    private readonly buffer: OutputBuffer,
    private readonly onOutput: ((tail: string) => void) | undefined,
  ) {
    this.#reader = stream.getReader();
  }

  /** Resolves when the stream ends, fails or is closed; never rejects. */
  async run(): Promise<void> {
    try {
      while (!this.#isClosed()) {
        const { done, value } = await this.#reader.read();
        if (done || this.#isClosed()) return;
        this.buffer.append(value);
        this.#notify();
      }
    } catch {
      // A broken stream keeps what was read; the exit code still decides the outcome.
    }
  }

  /** A method, not a field read: TypeScript would narrow the field across the awaits. */
  #isClosed(): boolean {
    return this.#closed;
  }

  /** No further output is delivered after this returns. */
  close(): void {
    this.#closed = true;
    this.#reader.cancel().catch(() => {});
  }

  #notify(): void {
    try {
      this.onOutput?.(this.buffer.tail());
    } catch {
      // A failing progress listener must not affect the run.
    }
  }
}
