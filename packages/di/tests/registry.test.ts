import { describe, expect, test } from "bun:test";
import {
  createRegistry,
  DuplicateBindingError,
  RegistryFrozenError,
  token,
  value,
} from "../src/index.ts";

describe("registry", () => {
  test("resolve returns the bound value with its type", () => {
    const Greeting = token<string>("Greeting");
    const app = createRegistry().bind(Greeting, value("hi")).build();
    const s: string = app.resolve(Greeting);
    expect(s).toBe("hi");
  });

  test("duplicate binding is rejected", () => {
    const Clock = token<number>("Clock");
    const registry = createRegistry().bind(Clock, value(1));
    expect(() => registry.bind(Clock, value(2))).toThrow(DuplicateBindingError);
    expect(() => registry.bind(Clock, value(2))).toThrow("Clock");
  });

  test("built container accepts no bindings", () => {
    const Clock = token<number>("Clock");
    const registry = createRegistry();
    registry.build();
    expect(() => registry.bind(Clock, value(1))).toThrow(RegistryFrozenError);
  });
});
