import type { Disposer, Resolver, ScopeLevel } from "./binding.ts";
import { value } from "./binding.ts";
import { BindingMap } from "./binding-map.ts";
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
  readonly #cache = new BindingMap();
  readonly #bindings: BindingMap;
  readonly #parent: ScopeNode | undefined;
  readonly #root: ScopeNode;
  readonly #children = new Set<ScopeNode>();
  #disposed = false;

  constructor(level: ScopeLevel, bindings: BindingMap, parent: ScopeNode | undefined) {
    this.level = level;
    this.#bindings = bindings;
    this.#parent = parent;
    this.#root = parent === undefined ? this : parent.#root;
  }

  resolve<T>(token: Token<T>): T {
    return this.#get(token, []);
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
    if (this.#parent !== undefined) this.#parent.#children.delete(this);
    return this.#ledger.close(() => this.#disposeChildren());
  }

  record(dispose: () => void | Promise<void>): void {
    this.#ledger.record(dispose);
  }

  [Symbol.asyncDispose](): Promise<void> {
    return this.dispose();
  }

  #get<T>(token: Token<T>, stack: Path): T {
    if (this.#disposed) throw new ScopeDisposedError(this.level);
    const binding = this.#bindings.get(token);
    const path = [...stack, token];
    if (binding === undefined) throw new MissingBindingError(names(path));
    if (stack.includes(token)) throw new CycleError(names(path));

    if (binding.kind === "value") return binding.value;
    if (binding.kind === "singleton") {
      return this.#cached(this.#root, token, binding.factory, binding.dispose, path);
    }
    if (binding.kind === "scoped") {
      const owner = this.#ownerOf(binding.level, path);
      return this.#cached(owner, token, binding.factory, binding.dispose, path);
    }
    return this.#instantiate(this, binding.factory, binding.dispose, path);
  }

  #cached<T>(
    owner: ScopeNode,
    token: Token<T>,
    factory: (r: Resolver) => T,
    dispose: Disposer<T> | undefined,
    path: Path,
  ): T {
    const hit = owner.#cache.get(token);
    if (hit?.kind === "value") return hit.value;
    const instance = this.#instantiate(owner, factory, dispose, path);
    owner.#cache.set(token, value(instance));
    return instance;
  }

  #instantiate<T>(
    owner: ScopeNode,
    factory: (r: Resolver) => T,
    dispose: Disposer<T> | undefined,
    path: Path,
  ): T {
    const instance = factory(owner.#resolverFor(path));
    if (dispose !== undefined) owner.record(() => dispose(instance));
    return instance;
  }

  #resolverFor(path: Path): Resolver {
    return { resolve: <T>(token: Token<T>): T => this.#get(token, path) };
  }

  #ownerOf(level: ScopeLevel, path: Path): ScopeNode {
    if (this.level === level) return this;
    for (let node = this.#parent; node !== undefined; node = node.#parent) {
      if (node.level === level) return node;
    }
    throw new ScopeMismatchError(names(path), level);
  }

  async #disposeChildren(): Promise<void> {
    const errors: unknown[] = [];
    for (const child of [...this.#children].toReversed()) {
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
export function createRootScope(bindings: BindingMap): Scope {
  const root = new ScopeNode("app", bindings, undefined);
  for (const dispose of bindings.valueDisposals()) root.record(dispose);
  return root;
}
