import { describe, expect, test } from "bun:test";
import {
  createRegistry,
  scoped,
  singleton,
  ScopeMismatchError,
  token,
  transient,
} from "../src/index.ts";

describe("lifetimes", () => {
  test("singleton is shared", () => {
    const Clock = token<object>("Clock");
    let calls = 0;
    const app = createRegistry()
      .bind(
        Clock,
        singleton(() => {
          calls++;
          return {};
        }),
      )
      .build();
    const a = app.createScope("request");
    const b = app.createScope("request");
    expect(a.resolve(Clock)).toBe(b.resolve(Clock));
    expect(app.resolve(Clock)).toBe(a.resolve(Clock));
    expect(calls).toBe(1);
  });

  test("singleton created once across many request scopes", () => {
    const Clock = token<object>("Clock");
    let calls = 0;
    const app = createRegistry()
      .bind(
        Clock,
        singleton(() => {
          calls++;
          return {};
        }),
      )
      .build();
    for (let i = 0; i < 50; i++) app.createScope("request").resolve(Clock);
    expect(calls).toBe(1);
  });

  test("scoped service is one instance per scope", () => {
    const Session = token<object>("Session");
    const app = createRegistry()
      .bind(
        Session,
        scoped("request", () => ({})),
      )
      .build();
    const a = app.createScope("request");
    const b = app.createScope("request");
    expect(a.resolve(Session)).toBe(a.resolve(Session));
    expect(a.resolve(Session)).not.toBe(b.resolve(Session));
  });

  test("scoped service is shared by descendants", () => {
    const Project = token<object>("Project");
    const Change = token<object>("Change");
    const app = createRegistry()
      .bind(
        Project,
        scoped("project", () => ({})),
      )
      .bind(
        Change,
        scoped("change", () => ({})),
      )
      .build();
    const project = app.createScope("project");
    const r1 = project.createScope("request");
    const r2 = project.createScope("request");
    expect(r1.resolve(Project)).toBe(r2.resolve(Project));
    expect(r1.resolve(Project)).toBe(project.resolve(Project));
    const change = project.createScope("change");
    expect(change.resolve(Project)).toBe(project.resolve(Project));
    expect(() => change.resolve(Change)).not.toThrow();
  });

  test("transient is new every time", () => {
    const Tmp = token<object>("Tmp");
    const app = createRegistry()
      .bind(
        Tmp,
        transient(() => ({})),
      )
      .build();
    expect(app.resolve(Tmp)).not.toBe(app.resolve(Tmp));
  });

  test("singleton depending on a request-scoped token fails", () => {
    const Session = token<object>("Session");
    const Service = token<object>("Service");
    const app = createRegistry()
      .bind(
        Session,
        scoped("request", () => ({})),
      )
      .bind(
        Service,
        singleton((r) => {
          r.resolve(Session);
          return {};
        }),
      )
      .build();
    const request = app.createScope("request");
    expect(() => request.resolve(Service)).toThrow(ScopeMismatchError);
  });

  test("factories are lazy", () => {
    const Clock = token<object>("Clock");
    let calls = 0;
    createRegistry()
      .bind(
        Clock,
        singleton(() => {
          calls++;
          return {};
        }),
      )
      .build();
    expect(calls).toBe(0);
  });
});
