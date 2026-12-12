/** Compile-time exhaustiveness check: fails to type-check when a union member is unhandled. */
export function assertNever(value: never): never {
  throw new Error(`unhandled case: ${JSON.stringify(value)}`);
}
