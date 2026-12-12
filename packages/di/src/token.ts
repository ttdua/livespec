/**
 * A typed key for a binding. Identity is by reference; `name` only appears in error messages.
 * `__type` is a phantom field that carries `T` to `resolve` without existing at runtime.
 */
export interface Token<T> {
  readonly name: string;
  readonly __type?: T;
}

export function token<T>(name: string): Token<T> {
  const t: Token<T> = Object.freeze({ name });
  return t;
}
