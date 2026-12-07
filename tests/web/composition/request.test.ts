import { describe, expect, test } from "bun:test";
import { createRegistry, scoped, token, type Scope } from "@livespec/di";
import {
  createHandle,
  type RequestEventLike,
} from "../../../apps/web/src/lib/server/composition/request.ts";

type Svc = { id: number };
const SvcToken = token<Svc>("svc");

function setup() {
  const disposed: Svc[] = [];
  let n = 0;
  const app = createRegistry()
    .bind(
      SvcToken,
      scoped("request", () => ({ id: ++n }), {
        dispose: (s) => {
          disposed.push(s);
        },
      }),
    )
    .build();
  return { app, disposed, handle: createHandle(() => app) };
}

const newEvent = (): RequestEventLike => ({ locals: {} });

describe("createHandle", () => {
  test("request service resolves through locals", async () => {
    const { handle } = setup();
    const event = newEvent();
    const got = await handle({
      event,
      resolve: (e) => (e.locals.scope as Scope).resolve(SvcToken),
    });
    expect(got.id).toBe(1);
  });

  test("request scope disposed after the response", async () => {
    const { handle, disposed } = setup();
    const event = newEvent();
    let svc: Svc | undefined;
    await handle({
      event,
      resolve: (e) => {
        svc = (e.locals.scope as Scope).resolve(SvcToken);
        return "ok";
      },
    });
    expect(disposed).toEqual([svc as Svc]);
  });

  test("disposes the scope when resolve throws", async () => {
    const { handle, disposed } = setup();
    const boom = new Error("boom");
    const promise = handle({
      event: newEvent(),
      resolve: (e) => {
        (e.locals.scope as Scope).resolve(SvcToken);
        throw boom;
      },
    });
    await expect(promise).rejects.toBe(boom);
    expect(disposed.length).toBe(1);
  });

  test("keeps the handler error when disposal also fails", async () => {
    const boom = new Error("boom");
    const app = createRegistry()
      .bind(
        SvcToken,
        scoped("request", () => ({ id: 1 }), {
          dispose: () => {
            throw new Error("dispose failed");
          },
        }),
      )
      .build();
    const promise = createHandle(() => app)({
      event: newEvent(),
      resolve: (e) => {
        (e.locals.scope as Scope).resolve(SvcToken);
        throw boom;
      },
    });
    await expect(promise).rejects.toBe(boom);
  });

  test("rejects with the disposal error when the handler succeeded", async () => {
    const app = createRegistry()
      .bind(
        SvcToken,
        scoped("request", () => ({ id: 1 }), {
          dispose: () => {
            throw new Error("dispose failed");
          },
        }),
      )
      .build();
    const promise = createHandle(() => app)({
      event: newEvent(),
      resolve: (e) => (e.locals.scope as Scope).resolve(SvcToken),
    });
    await expect(promise).rejects.toBeInstanceOf(AggregateError);
  });

  test("scopes are not shared between requests", async () => {
    const { handle } = setup();
    const resolveSvc = (e: RequestEventLike) => (e.locals.scope as Scope).resolve(SvcToken);
    const a = await handle({ event: newEvent(), resolve: resolveSvc });
    const b = await handle({ event: newEvent(), resolve: resolveSvc });
    expect(a).not.toBe(b);
  });
});
