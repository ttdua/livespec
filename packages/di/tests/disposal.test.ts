import { describe, expect, test } from "bun:test";
import { createRegistry, scoped, singleton, token, transient, value } from "../src/index.ts";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("disposal", () => {
  test("reverse order, each end before next start", async () => {
    const log: string[] = [];
    const make = (name: string) =>
      value(name, {
        dispose: async () => {
          log.push(`start ${name}`);
          await tick();
          log.push(`end ${name}`);
        },
      });
    const A = token<string>("A");
    const B = token<string>("B");
    const C = token<string>("C");
    const app = createRegistry().bind(A, make("a")).bind(B, make("b")).bind(C, make("c")).build();
    await app.dispose();
    expect(log).toEqual(["start c", "end c", "start b", "end b", "start a", "end a"]);
  });

  test("values are disposed after lazily created instances", async () => {
    const log: string[] = [];
    const V = token<string>("V");
    const L = token<string>("L");
    const app = createRegistry()
      .bind(V, value("v", { dispose: () => void log.push("value") }))
      .bind(
        L,
        singleton(() => "lazy", { dispose: () => void log.push("lazy") }),
      )
      .build();
    app.resolve(L);
    await app.dispose();
    expect(log).toEqual(["lazy", "value"]);
  });

  test("owner scope disposes a scoped instance", async () => {
    const log: string[] = [];
    const P = token<object>("P");
    const app = createRegistry()
      .bind(
        P,
        scoped("project", () => ({}), { dispose: () => void log.push("project") }),
      )
      .build();
    const project = app.createScope("project");
    const request = project.createScope("request");
    request.resolve(P);
    await request.dispose();
    expect(log).toEqual([]);
    await project.dispose();
    expect(log).toEqual(["project"]);
  });

  test("children before parent", async () => {
    const log: string[] = [];
    const T = token<string>("T");
    const app = createRegistry()
      .bind(
        T,
        transient(() => "t", { dispose: () => void log.push("transient") }),
      )
      .build();
    const project = app.createScope("project");
    const child = project.createScope("request");
    child.resolve(T);
    project.resolve(T);
    await project.dispose();
    expect(log).toEqual(["transient", "transient"]);
  });

  test("app dispose disposes open child scopes first", async () => {
    const log: string[] = [];
    const Req = token<string>("Req");
    const App = token<string>("App");
    const app = createRegistry()
      .bind(App, value("app", { dispose: () => void log.push("app") }))
      .bind(
        Req,
        transient(() => "req", { dispose: () => void log.push("req") }),
      )
      .build();
    app.createScope("request").resolve(Req);
    await app.dispose();
    expect(log).toEqual(["req", "app"]);
  });

  test("a failing disposer does not stop the others", async () => {
    const log: string[] = [];
    const boom = new Error("boom");
    const A = token<string>("A");
    const B = token<string>("B");
    const app = createRegistry()
      .bind(A, value("a", { dispose: () => void log.push("a") }))
      .bind(
        B,
        value("b", {
          dispose: () => {
            throw boom;
          },
        }),
      )
      .build();
    let error: unknown;
    try {
      await app.dispose();
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(AggregateError);
    if (!(error instanceof AggregateError)) throw error;
    expect(error.errors).toEqual([boom]);
    expect(log).toEqual(["a"]);
  });

  test("idempotent disposal", async () => {
    const log: string[] = [];
    const A = token<string>("A");
    const app = createRegistry()
      .bind(A, value("a", { dispose: () => void log.push("a") }))
      .build();
    const first = app.dispose();
    const second = app.dispose();
    expect(second).toBe(first);
    await first;
    await app.dispose();
    expect(log).toEqual(["a"]);
  });

  test("await using works through Symbol.asyncDispose", async () => {
    const log: string[] = [];
    const R = token<string>("R");
    const app = createRegistry()
      .bind(
        R,
        scoped("request", () => "r", { dispose: () => void log.push("r") }),
      )
      .build();
    {
      await using scope = app.createScope("request");
      scope.resolve(R);
      expect(log).toEqual([]);
    }
    expect(log).toEqual(["r"]);
  });

  test("values are created at build in bind order", async () => {
    const log: string[] = [];
    const A = token<string>("A");
    const B = token<string>("B");
    const app = createRegistry()
      .bind(A, value("a", { dispose: () => void log.push("A") }))
      .bind(B, value("b", { dispose: () => void log.push("B") }))
      .build();
    await app.dispose();
    expect(log).toEqual(["B", "A"]);
  });
});
