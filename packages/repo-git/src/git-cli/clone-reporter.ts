import type { CloneProgress, Logger } from "@livespec/contracts";
import { errorName } from "../error-name.ts";
import { createProgressParser } from "./clone-progress.ts";

/**
 * Parses git stderr into progress reports for one clone call. A throwing consumer does not stop
 * the clone and its first failure is logged; nothing is reported after `close`.
 */
export class CloneReporter {
  #last: CloneProgress | undefined;
  #closed = false;
  #consumerFailed = false;
  readonly #parser: ReturnType<typeof createProgressParser>;
  readonly #onProgress: (p: CloneProgress) => void;

  readonly #logger: Logger;

  constructor(onProgress: (p: CloneProgress) => void, logger: Logger) {
    this.#logger = logger;
    this.#onProgress = onProgress;
    this.#parser = createProgressParser((p) => this.#emit(p));
  }

  /** Bound so it can be handed to the runner directly. */
  readonly pushStderr = (chunk: string): void => {
    if (!this.#closed) this.#parser.push(chunk);
  };

  /** On success: flush a trailing fragment, then guarantee a final `resolving` 100. */
  finish(): void {
    if (this.#closed) return;
    this.#parser.end();
    if (this.#last?.phase === "resolving" && this.#last.percent === 100) return;
    this.#emit({ phase: "resolving", percent: 100 });
  }

  /** Drops everything that arrives later. */
  close(): void {
    this.#closed = true;
  }

  #emit(p: CloneProgress): void {
    this.#last = p;
    if (this.#closed) return;
    try {
      this.#onProgress(p);
    } catch (error) {
      if (this.#consumerFailed) return;
      this.#consumerFailed = true;
      this.#logger.warn("clone progress consumer failed", { error: errorName(error) });
    }
  }
}
