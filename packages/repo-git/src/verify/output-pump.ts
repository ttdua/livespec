import type { Logger } from "@livespec/contracts";
import { errorName } from "../error-name.ts";
import type { OutputBuffer } from "./output-buffer.ts";

/** Reads a child's stdout into an `OutputBuffer`; stops cleanly once closed. */
export class OutputPump {
  #closed = false;
  #listenerFailed = false;
  readonly #reader: ReadableStreamDefaultReader<Uint8Array>;

  constructor(
    stream: ReadableStream<Uint8Array>,
    private readonly buffer: OutputBuffer,
    private readonly onOutput: ((tail: string) => void) | undefined,
    private readonly logger: Logger,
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
    } catch (error) {
      this.logger.warn("verify output not read", { error: errorName(error) });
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
    } catch (error) {
      if (this.#listenerFailed) return;
      this.#listenerFailed = true;
      this.logger.warn("verify output listener failed", { error: errorName(error) });
    }
  }
}
