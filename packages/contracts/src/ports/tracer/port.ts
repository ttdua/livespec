/** Attribute values accepted on a span. */
export type SpanAttributes = Readonly<Record<string, string | number | boolean>>;

/** Handle passed to the body of a traced operation. */
export interface Span {
  setAttribute(key: string, value: string | number | boolean): void;
  recordError(error: unknown): void;
}

/** Tracer. Adapters: none yet; fake: `noopTracer`. */
export interface Tracer {
  /**
   * Runs `fn` inside a named span. When `T` is a promise the span ends on
   * settle and the same promise is returned.
   */
  span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T;
}
