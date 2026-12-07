/** Formats a resolution path as `"A" → "B" → "C"`. */
export function formatPath(path: readonly string[]): string {
  return path.map((name) => `"${name}"`).join(" → ");
}

export class DiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class DuplicateBindingError extends DiError {
  constructor(token: { readonly name: string }) {
    super(`token "${token.name}" is already bound`);
  }
}

export class RegistryFrozenError extends DiError {
  constructor() {
    super("registry is already built; bindings cannot change");
  }
}

export class MissingBindingError extends DiError {
  readonly path: readonly string[];

  constructor(path: readonly string[]) {
    super(`no binding for ${formatPath(path)}`);
    this.path = path;
  }
}

export class CycleError extends DiError {
  readonly path: readonly string[];

  constructor(path: readonly string[]) {
    super(`dependency cycle: ${formatPath(path)}`);
    this.path = path;
  }
}

export class ScopeMismatchError extends DiError {
  readonly path: readonly string[];
  readonly level: string;

  constructor(path: readonly string[], level: string) {
    super(`${formatPath(path)} is scoped to "${level}" and has no "${level}" scope in this chain`);
    this.path = path;
    this.level = level;
  }
}

export class ScopeLevelError extends DiError {
  constructor(parent: string, child: string) {
    super(`scope level "${child}" must be deeper than "${parent}"`);
  }
}

export class ScopeDisposedError extends DiError {
  constructor(level: string) {
    super(`"${level}" scope is disposed and cannot resolve`);
  }
}
