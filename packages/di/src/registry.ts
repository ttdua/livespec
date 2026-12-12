import type { Binding } from "./binding.ts";
import { DuplicateBindingError, RegistryFrozenError } from "./errors.ts";
import type { Scope } from "./scope.ts";
import { createRootScope } from "./scope.ts";
import type { Token } from "./token.ts";

export interface Registry {
  bind<T>(token: Token<T>, binding: Binding<T>): Registry;
  build(): Scope;
}

export function createRegistry(): Registry {
  const bindings = new Map<Token<unknown>, Binding<unknown>>();
  let built = false;
  const registry: Registry = {
    bind<T>(token: Token<T>, binding: Binding<T>): Registry {
      if (built) throw new RegistryFrozenError();
      if (bindings.has(token)) throw new DuplicateBindingError(token);
      // Binding<T> is not assignable to Binding<unknown> (the disposer is contravariant).
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- heterogeneous map stores erased bindings; resolve restores T through the token
      bindings.set(token, binding as Binding<unknown>);
      return registry;
    },
    build(): Scope {
      if (built) throw new RegistryFrozenError();
      built = true;
      return createRootScope(bindings);
    },
  };
  return registry;
}
