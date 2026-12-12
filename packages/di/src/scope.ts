import type { Binding, Disposer, Resolver, ScopeLevel } from "./binding.ts";
import { DisposalLedger } from "./disposal.ts";
import {
  CycleError,
  MissingBindingError,
  ScopeDisposedError,
  ScopeLevelError,
  ScopeMismatchError,
} from "./errors.ts";
import type { Token } from "./token.ts";

export interface Scope extends Resolver, AsyncDisposable {
  readonly level: ScopeLevel;
  createScope(level: ScopeLevel): Scope;
  dispose(): Promise<void>;
}

type Bindings = ReadonlyMap<Token<unknown>, Binding<unknown>>;
type Path = readonly Token<unknown>[];

const LEVELS: readonly ScopeLevel[] = ["app", "project", "change", "request"];

function rank(level: ScopeLevel): number {
  return LEVELS.indexOf(level);
}

function names(path: Path): string[] {
  return path.map((token) => token.name);
}

class ScopeNode implements Scope {
  readonly level: ScopeLevel;
  readonly #ledger = new DisposalLedger();
  readonly #cache = new Map<Token<unknown>, unknown>();
  readonly #bindings: Bindings;
  readonly #parent: ScopeNode | undefined;
  readonly #root: ScopeNode;
  readonly #children = new Set<ScopeNode>();
  #disposed = false;

  constructor(level: ScopeLevel, bindings: Bindings, parent: ScopeNode | undefined) {
    this.level = level;
    this.#bindings = bindings;
    this.#parent = parent;
    this.#root = parent ? parent.#root : this;
  }

  resolve<T>(token: Token<T>): T {
    // Tokens carry T only as a phantom type; the binding map is type-erased.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TypeScript cannot relate a heterogeneous Token<unknown> map to Token<T>
    return this.#get(token, []) as T;
  }

  createScope(level: ScopeLevel): Scope {
    if (this.#disposed) throw new ScopeDisposedError(this.level);
    if (rank(level) <= rank(this.level)) throw new ScopeLevelError(this.level, level);
    const child = new ScopeNode(level, this.#bindings, this);
    this.#children.add(child);
    return child;
  }

  dispose(): Promise<void> {
    this.#disposed = true;
    if (this.#parent) this.#parent.#children.delete(this);
    return this.#ledger.close(() => this.#disposeChildren());
  }

  record(dispose: () => void | Promise<void>): void {
    this.#ledger.record(dispose);
  }

  [Symbol.asyncDispose](): Promise<void> {
    return this.dispose();
  }

  #get(token: Token<unknown>, stack: Path): unknown {
    if (this.#disposed) throw new ScopeDisposedError(this.level);
    const binding = this.#bindings.get(token);
    const path = [...stack, token];
    if (binding === undefined) throw new MissingBindingError(names(path));
    if (stack.includes(token)) throw new CycleError(names(path));

    switch (binding.kind) {
      case "value":
        return binding.value;
      case "singleton":
        return this.#cached(this.#root, token, binding.factory, binding.dispose, path);
      case "scoped":
        return this.#cached(
          this.#ownerOf(binding.level, path),
          token,
          binding.factory,
          binding.dispose,
          path,
        );
      case "transient":
        return this.#instantiate(this, binding.factory, binding.dispose, path);
    }
  }

  #cached(
    owner: ScopeNode,
    token: Token<unknown>,
    factory: (r: Resolver) => unknown,
    dispose: Disposer<unknown> | undefined,
    path: Path,
  ): unknown {
    if (owner.#cache.has(token)) return owner.#cache.get(token);
    const instance = this.#instantiate(owner, factory, dispose, path);
    owner.#cache.set(token, instance);
    return instance;
  }

  #instantiate(
    owner: ScopeNode,
    factory: (r: Resolver) => unknown,
    dispose: Disposer<unknown> | undefined,
    path: Path,
  ): unknown {
    const instance = factory(owner.#resolverFor(path));
    if (dispose) owner.record(() => dispose(instance));
    return instance;
  }

  #resolverFor(path: Path): Resolver {
    return {
      // Same type-erased lookup as `resolve`.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TypeScript cannot relate a heterogeneous Token<unknown> map to Token<T>
      resolve: <T>(token: Token<T>): T => this.#get(token, path) as T,
    };
  }

  #ownerOf(level: ScopeLevel, path: Path): ScopeNode {
    if (this.level === level) return this;
    for (let node = this.#parent; node; node = node.#parent) {
      if (node.level === level) return node;
    }
    throw new ScopeMismatchError(names(path), level);
  }

  async #disposeChildren(): Promise<void> {
    const errors: unknown[] = [];
    for (const child of [...this.#children].reverse()) {
      try {
        await child.dispose();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) throw new AggregateError(errors, "child scope disposal failed");
  }
}

/** Builds the app root scope over frozen bindings; `value` bindings are recorded in bind order. */
export function createRootScope(bindings: Bindings): Scope {
  const root = new ScopeNode("app", bindings, undefined);
  for (const binding of bindings.values()) {
    if (binding.kind !== "value" || !binding.dispose) continue;
    const dispose = binding.dispose;
    const instance = binding.value;
    root.record(() => dispose(instance));
  }
  return root;
}
