/** @throws always; a call here does not type check while a case is unhandled. */
export function assertNever(_value: never): never {
  throw new Error("unhandled case");
}
