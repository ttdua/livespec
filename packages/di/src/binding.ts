import type { Token } from "./token.ts";

export type ScopeLevel = "app" | "project" | "change" | "request";

export interface Resolver {
  resolve<T>(token: Token<T>): T;
}

export type Disposer<T> = (instance: T) => void | Promise<void>;

export type Binding<T> =
  | {
      readonly kind: "singleton";
      readonly factory: (r: Resolver) => T;
      readonly dispose?: Disposer<T>;
    }
  | {
      readonly kind: "scoped";
      readonly level: ScopeLevel;
      readonly factory: (r: Resolver) => T;
      readonly dispose?: Disposer<T>;
    }
  | {
      readonly kind: "transient";
      readonly factory: (r: Resolver) => T;
      readonly dispose?: Disposer<T>;
    }
  | { readonly kind: "value"; readonly value: T; readonly dispose?: Disposer<T> };

export interface BindingOptions<T> {
  readonly dispose?: Disposer<T>;
}

export function singleton<T>(factory: (r: Resolver) => T, opts?: BindingOptions<T>): Binding<T> {
  return { kind: "singleton", factory, dispose: opts?.dispose };
}

export function scoped<T>(
  level: ScopeLevel,
  factory: (r: Resolver) => T,
  opts?: BindingOptions<T>,
): Binding<T> {
  return { kind: "scoped", level, factory, dispose: opts?.dispose };
}

export function transient<T>(factory: (r: Resolver) => T, opts?: BindingOptions<T>): Binding<T> {
  return { kind: "transient", factory, dispose: opts?.dispose };
}

export function value<T>(v: T, opts?: BindingOptions<T>): Binding<T> {
  return { kind: "value", value: v, dispose: opts?.dispose };
}
