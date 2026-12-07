import { describe, expect, test } from "bun:test";
import {
  CycleError,
  DiError,
  DuplicateBindingError,
  MissingBindingError,
  RegistryFrozenError,
  ScopeDisposedError,
  ScopeLevelError,
  ScopeMismatchError,
} from "./index";

describe("errors", () => {
  test("every DI error extends DiError", () => {
    expect(new DuplicateBindingError({ name: "X" })).toBeInstanceOf(DiError);
    expect(new RegistryFrozenError()).toBeInstanceOf(DiError);
    expect(new MissingBindingError(["X"])).toBeInstanceOf(DiError);
    expect(new CycleError(["X", "X"])).toBeInstanceOf(DiError);
    expect(new ScopeMismatchError(["X"], "change")).toBeInstanceOf(DiError);
    expect(new ScopeLevelError("app", "app")).toBeInstanceOf(DiError);
    expect(new ScopeDisposedError("request")).toBeInstanceOf(DiError);
  });

  test("errors carry the name of their class", () => {
    expect(new CycleError(["X", "X"]).name).toBe("CycleError");
  });
});
