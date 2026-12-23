import type { WebScreen } from "@e2e-dev/web";

export const REMOTE = "/src/lib/features/dev-fixture/remote/fixture.remote.ts";

/** An argument of a remote function: whatever survives JSON. */
export type RemoteArg =
  | string
  | number
  | boolean
  | null
  | readonly RemoteArg[]
  | { readonly [key: string]: RemoteArg | undefined };

type RemoteCall = {
  module: string;
  name: string;
  /** The arguments as JSON. */
  args: string;
  catching: boolean;
};

/** Waits until the root layout has hydrated: a navigation resolves before that. */
export async function whenHydrated(screen: WebScreen): Promise<void> {
  await screen.locator("html[data-hydrated]").waitFor({ state: "attached" });
}

/** Waits until the top dialog scope is active and has a binding, so a shortcut press lands once. */
export async function whenShortcutScope(screen: WebScreen, scope: string): Promise<void> {
  await screen.locator(`html[data-shortcuts-scope="${scope}"]`).waitFor({ state: "attached" });
}

type RemoteOutcome = { value?: string; failure?: { status?: number; message?: string } };

/**
 * Calls the remote function `name` exported by `module` inside the screen, so it goes through the
 * app's own client. The module is untyped at runtime, hence the checks on what the import yields.
 * With `catching`, a rejection becomes `failure`; without it, it fails the test.
 */
export async function invokeRemote(screen: WebScreen, call: RemoteCall): Promise<RemoteOutcome> {
  await whenHydrated(screen);
  return screen.evaluate(async (request: RemoteCall): Promise<RemoteOutcome> => {
    // the page function is serialised, so it cannot call helpers from this module
    const field = (source: unknown, key: string): unknown =>
      typeof source === "object" && source !== null
        ? Object.getOwnPropertyDescriptor(source, key)?.value
        : undefined;
    const loaded: unknown = await import(
      /* @vite-ignore */ new URL(request.module, location.href).href
    );
    const fn = field(loaded, request.name);
    if (typeof fn !== "function") {
      throw new Error(`${request.module} has no function ${request.name}`);
    }
    try {
      const result: unknown = await Reflect.apply(fn, undefined, JSON.parse(request.args));
      return result === undefined ? {} : { value: JSON.stringify(result) };
    } catch (cause) {
      if (!request.catching) throw cause;
      const status = field(cause, "status");
      const message = field(field(cause, "body") ?? cause, "message");
      return {
        failure: {
          ...(typeof status === "number" ? { status } : {}),
          ...(typeof message === "string" ? { message } : {}),
        },
      };
    }
  }, call);
}

/** Resolves to what the remote function returns. */
export async function callRemote(
  screen: WebScreen,
  module: string,
  name: string,
  ...args: RemoteArg[]
): Promise<unknown> {
  const call = { module, name, args: JSON.stringify(args), catching: false };
  const { value } = await invokeRemote(screen, call);
  return value === undefined ? undefined : (JSON.parse(value) as unknown);
}

export async function seed(
  screen: WebScreen,
  name: string,
  ...args: RemoteArg[]
): Promise<unknown> {
  await ensureApp(screen);
  return callRemote(screen, REMOTE, name, ...args);
}

/** Resolves to the rejection's status and message, or null when the call succeeds. */
export async function failureOf(
  screen: WebScreen,
  module: string,
  name: string,
  arg: RemoteArg,
): Promise<{ status: unknown; message: unknown } | null> {
  const call = { module, name, args: JSON.stringify([arg]), catching: true };
  const { failure } = await invokeRemote(screen, call);
  return failure === undefined ? null : { status: failure.status, message: failure.message };
}

/** The HTTP status of the error the remote rejects with, 0 when it resolves, -1 without a status. */
export async function statusOf(
  screen: WebScreen,
  module: string,
  name: string,
  arg: RemoteArg,
): Promise<number> {
  const failure = await failureOf(screen, module, name, arg);
  if (failure === null) return 0;
  return typeof failure.status === "number" ? failure.status : -1;
}

/** Whether the screen has loaded no page yet: its first tab is not open, or it is blank. */
async function isBlank(screen: WebScreen): Promise<boolean> {
  try {
    return (await screen.url()) === "about:blank";
  } catch (cause) {
    if (Object(cause).code === "APP_NOT_OPEN") return true;
    throw cause;
  }
}

/** The page must have loaded an app URL first so the dynamic imports resolve against the dev server. */
export async function ensureApp(screen: WebScreen): Promise<void> {
  if (await isBlank(screen)) await screen.navigate("/");
}
