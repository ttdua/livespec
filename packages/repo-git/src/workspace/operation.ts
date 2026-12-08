import type { Async, Logger, SpanAttributes, Tracer } from "@livespec/contracts";
import type { RepoWorkspaceErrorCode } from "./errors.ts";
import type { SerialQueue } from "./serial.ts";

const NOTABLE: ReadonlySet<string> = new Set(["failed", "unauthorized", "rejected"]);

type Outcome<T> = Async<T, RepoWorkspaceErrorCode>;

/** Applies the per-clone queue, the `repo.<name>` span and the outcome log. */
export class Operation {
  readonly #queue: SerialQueue;
  readonly #logger: Logger;
  readonly #tracer: Tracer;

  constructor(queue: SerialQueue, logger: Logger, tracer: Tracer) {
    this.#queue = queue;
    this.#logger = logger;
    this.#tracer = tracer;
  }

  run<T>(name: string, key: string, attrs: SpanAttributes, fn: () => Outcome<T>): Outcome<T> {
    return this.#tracer.span(
      `repo.${name}`,
      async () => {
        const result = await this.#queue.run(key, fn);
        if (result.ok) this.#logger.info(`repo.${name}`, attrs);
        else {
          const level = NOTABLE.has(result.error.code) ? "warn" : "debug";
          this.#logger[level](`repo.${name} failed`, { ...attrs, code: result.error.code });
        }
        return result;
      },
      attrs,
    );
  }
}
