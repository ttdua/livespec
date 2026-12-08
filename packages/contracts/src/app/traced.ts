import type { DomainError } from "../kernel/errors.ts";
import type { Result } from "../kernel/result.ts";
import type { Span, SpanAttributes, Tracer } from "../ports/tracer/port.ts";

/** Runs `fn` in a span; a refused result is recorded as `error.code` on the span. */
export function traced<T, C extends string>(
  tracer: Tracer,
  name: string,
  attributes: SpanAttributes,
  fn: (span: Span) => Promise<Result<T, DomainError<C>>>,
): Promise<Result<T, DomainError<C>>> {
  return tracer.span(
    name,
    async (span) => {
      const result = await fn(span);
      if (!result.ok) span.setAttribute("error.code", result.error.code);
      return result;
    },
    attributes,
  );
}
