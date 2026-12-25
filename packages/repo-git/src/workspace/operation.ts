import type { Async, DomainError, Logger, SpanAttributes, Tracer } from "@livespec/contracts";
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
        else this.#logFailure(name, attrs, result.error);
        return result;
      },
      attrs,
    );
  }

  /** A refusal for a status that could not be read is a warning with the code of that read. */
  #logFailure(
    name: string,
    attrs: SpanAttributes,
    { code, details }: DomainError<RepoWorkspaceErrorCode>,
  ): void {
    const statusCode = details?.["statusCode"];
    const isUnreadable = typeof statusCode === "string";
    const level = isUnreadable || NOTABLE.has(code) ? "warn" : "debug";
    const fields = { ...attrs, code, ...(isUnreadable ? { statusCode } : {}) };
    this.#logger[level](`repo.${name} failed`, fields);
  }
}
