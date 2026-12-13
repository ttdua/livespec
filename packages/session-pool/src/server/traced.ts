import type { DomainError, Result, Span, SpanAttributes, Tracer } from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";

/** Runs a pool command in the span `session_pool.<command>`; a refused result sets `error.code`. */
export function tracedCommand<T, C extends string>(
  tracer: Tracer,
  command: string,
  attributes: SpanAttributes,
  fn: (span: Span) => Promise<Result<T, DomainError<C>>>,
): Promise<Result<T, DomainError<C>>> {
  return traced(tracer, `session_pool.${command}`, attributes, fn);
}
