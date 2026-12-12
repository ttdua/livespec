import type { Binding } from "./binding.ts";
import type { Token } from "./token.ts";

type Disposal = () => void | Promise<void>;

/**
 * Token-keyed storage where each token's `T` selects the `Binding<T>` stored under it. The scope
 * also uses it for resolved instances (as `value` bindings), so the single erasure lives here.
 */
export class BindingMap {
  readonly #entries = new Map<Token<unknown>, unknown>();
  readonly #valueDisposals: Disposal[] = [];

  has(token: Token<unknown>): boolean {
    return this.#entries.has(token);
  }

  set<T>(token: Token<T>, binding: Binding<T>): void {
    this.#entries.set(token, binding);
    if (binding.kind === "value" && binding.dispose !== undefined) {
      const { dispose, value } = binding;
      this.#valueDisposals.push(() => dispose(value));
    }
  }

  get<T>(token: Token<T>): Binding<T> | undefined {
    const binding = this.#entries.get(token);
    // `set` is the only writer and ties the stored binding's `T` to the token's `T`. TypeScript
    // has no map type whose value type depends on each key's phantom type parameter.
    // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- heterogeneous map keyed by phantom-typed tokens
    return binding as Binding<T> | undefined;
  }

  /** Disposers of `value` bindings, in bind order. */
  valueDisposals(): readonly Disposal[] {
    return this.#valueDisposals;
  }
}
