import type { DomainError, Result, Span, SpanAttributes, Tracer } from "@livespec/contracts";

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
