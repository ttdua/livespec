/** Marks a branch the compiler proves unreachable; throws if a runtime value escapes the types. */
export function assertNever(value: never): never {
  throw new Error(`unreachable: ${JSON.stringify(value)}`);
}
