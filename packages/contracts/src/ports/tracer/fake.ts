import type { Span, Tracer } from "./port.ts";

const noopSpan: Span = {
  setAttribute: () => {},
  recordError: () => {},
};

/** Tracer that runs the body without recording anything. */
export const noopTracer: Tracer = {
  span: (_name, fn) => fn(noopSpan),
};
