import { describe, expect, test } from "bun:test";
import {
  createRegistry,
  CycleError,
  MissingBindingError,
  ScopeDisposedError,
  ScopeLevelError,
  ScopeMismatchError,
  scoped,
  singleton,
  token,
  value,
} from "../src/index.ts";

describe("scopes", () => {
  test("request directly under the app resolves app singletons", () => {
    const Clock = token<number>("Clock");
    const app = createRegistry().bind(Clock, value(7)).build();
    expect(app.createScope("request").resolve(Clock)).toBe(7);
  });

  test("invalid child level is rejected", () => {
    const app = createRegistry().build();
    let error: unknown;
    try {
      app.createScope("change").createScope("project");
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ScopeLevelError);
    if (!(error instanceof Error)) throw error;
    expect(error.message).toContain("change");
    expect(error.message).toContain("project");
  });

  test("a scope at the same level as its parent is rejected", () => {
    const app = createRegistry().build();
    const request = app.createScope("request");
    expect(() => request.createScope("request")).toThrow(ScopeLevelError);
  });

  test("scoped service outside its level fails", () => {
    const Change = token<object>("Change");
    const app = createRegistry()
      .bind(
        Change,
        scoped("change", () => ({})),
      )
      .build();
    let error: unknown;
    try {
      app.createScope("request").resolve(Change);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ScopeMismatchError);
    if (!(error instanceof ScopeMismatchError)) throw error;
    expect(error.level).toBe("change");
    expect(error.path).toContain("Change");
  });

  test("unbound token deep in the graph", () => {
    const Store = token<object>("Store");
    const Repo = token<object>("Repo");
    const Service = token<object>("Service");
    const app = createRegistry()
      .bind(
        Service,
        singleton<object>((r) => ({ repo: r.resolve(Repo) })),
      )
      .bind(
        Repo,
        singleton<object>((r) => ({ store: r.resolve(Store) })),
      )
      .build();
    let error: unknown;
    try {
      app.resolve(Service);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(MissingBindingError);
    if (!(error instanceof MissingBindingError)) throw error;
    expect(error.path).toEqual(["Service", "Repo", "Store"]);
    expect(error.message).toContain(`"Service" → "Repo" → "Store"`);
  });

  test("cycle is reported with its path", () => {
    const A = token<object>("A");
    const B = token<object>("B");
    const app = createRegistry()
      .bind(
        A,
        singleton<object>((r) => ({ b: r.resolve(B) })),
      )
      .bind(
        B,
        singleton<object>((r) => ({ a: r.resolve(A) })),
      )
      .build();
    let error: unknown;
    try {
      app.resolve(A);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(CycleError);
    if (!(error instanceof CycleError)) throw error;
    expect(error.path).toEqual(["A", "B", "A"]);
  });

  test("disposed scope refuses to resolve", async () => {
    const Clock = token<number>("Clock");
    const app = createRegistry().bind(Clock, value(1)).build();
    const request = app.createScope("request");
    await request.dispose();
    expect(() => request.resolve(Clock)).toThrow(ScopeDisposedError);
  });
});
