import { isRecord } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import { errorName } from "@livespec/session-pool";
import { remoteSpanName, type WebTelemetry } from "@livespec/telemetry";
import { parseRemoteCall } from "./remote-call.ts";
import { LoggerToken, WebTelemetryToken } from "./tokens.ts";

/** The slice of kit's RequestEvent the handle needs; keeps this file free of `App.Locals`. */
export interface RequestEventLike {
  locals: { scope?: Scope; remoteFailure?: { status: number } };
  request: Request;
  route: { id: string | null };
}

/** The slice of kit's `ResolveOptions` the handle sets. */
export interface ResolveOptions {
  transformPageChunk?: (input: { html: string; done: boolean }) => string | undefined;
}

const TELEMETRY_PLACEHOLDER = "%livespec.telemetry%";

const statusOf = (result: Response): number => result.status;

/** Runs `step` and drops whatever it throws. */
function bestEffort(step: () => void): void {
  try {
    step();
    // oxlint-disable-next-line eslint/no-empty
  } catch {}
}

/**
 * Kit answers a failing remote call with a 200 JSON body, so the response status says nothing;
 * `reportServerError` leaves the real status on the locals.
 */
const callStatus = (event: RequestEventLike, result: Response): number =>
  event.locals.remoteFailure?.status ?? statusOf(result);

const isEventStream = (result: Response): result is Response & { body: ReadableStream } =>
  result.body !== null &&
  (result.headers.get("content-type") ?? "").startsWith("text/event-stream");

/**
 * Runs `resolve` as a named remote call when the request is one, and wraps an event-stream body in
 * a stream span. Without telemetry the response is returned untouched.
 */
async function traceRemote(
  web: WebTelemetry,
  event: RequestEventLike,
  remoteFiles: Readonly<Record<string, string>>,
  resolve: () => Response | Promise<Response>,
): Promise<Response> {
  const call = parseRemoteCall(new URL(event.request.url).pathname, remoteFiles);
  const resolved = await web.nameRemoteCall(
    call,
    async () => resolve(),
    (r) => callStatus(event, r),
  );
  if (call === undefined || !web.enabled || !isEventStream(resolved)) return resolved;
  // Wrapped under the request span; `web` was resolved before the scope is disposed.
  const body = web.traceStream(
    remoteSpanName(call),
    resolved.body,
    () => event.request.signal.aborted,
  );
  return new Response(body, resolved);
}

/**
 * Builds a `handle` that gives every request its own `request` scope, disposed after the response,
 * and runs `resolve` inside the request span of the bound web telemetry. A remote call (identified
 * through `remoteFiles`, hash → file) runs in its own span; its event-stream body gets a stream span.
 * When the handler throws, its error wins over a failed disposal, which is logged as a warning.
 */
export function createHandle(
  getApp: () => Scope | Promise<Scope>,
  remoteFiles: Readonly<Record<string, string>> = {},
) {
  return async <E extends RequestEventLike>(input: {
    event: E;
    resolve: (event: E, opts?: ResolveOptions) => Response | Promise<Response>;
  }): Promise<Response> => {
    const app = await getApp();
    const logger = app.resolve(LoggerToken);
    const scope = app.createScope("request");
    const { event } = input;
    event.locals.scope = scope;
    let result: Response;
    try {
      const web = scope.resolve(WebTelemetryToken);
      result = await web.traceRequest(
        event.request,
        event.route.id,
        // The head is computed inside the span; the chunk transform may run after it ends.
        (pageHead) =>
          traceRemote(web, event, remoteFiles, () =>
            input.resolve(event, {
              // A replacer function inserts the head literally (no `$&` patterns).
              transformPageChunk: ({ html }) => html.replace(TELEMETRY_PLACEHOLDER, () => pageHead),
            }),
          ),
        statusOf,
      );
    } catch (error) {
      await scope.dispose().catch((disposal: unknown) =>
        bestEffort(() =>
          logger.warn("request scope not disposed", {
            route: event.route.id,
            error: errorName(disposal),
          }),
        ),
      );
      throw error;
    }
    await scope.dispose();
    return result;
  };
}

/** The slice of kit's `HandleServerError` input `reportServerError` reads. */
export interface ServerErrorLike {
  kind: "app" | "framework" | "unknown" | "validation";
  error: unknown;
  /** Validation failures only: the schema issues (their messages and values are never read). */
  issues?:
    readonly { path?: readonly unknown[] | undefined; message?: string | undefined }[] | undefined;
  /** Validation failures only: the remote function, as kit reports it. */
  remote?: { name?: string | undefined; file?: string | undefined } | undefined;
  event: {
    locals: { scope?: Scope; remoteFailure?: { status: number } };
    route: { id: string | null };
  };
}

const MAX_ISSUES = 20;
const MAX_PATH_LENGTH = 64;

/**
 * `name` or `a.b` from an issue path whose items are keys, indexes or `{ key }` objects; never a
 * value. Record keys may be controlled by the caller, so the path is capped; items that carry no
 * key are skipped.
 */
function fieldPath(path: readonly unknown[] | undefined): string {
  const parts: string[] = [];
  for (const item of path ?? []) {
    const key = isRecord(item) ? item.key : item;
    if (typeof key === "string" || typeof key === "number") parts.push(String(key));
  }
  return parts.join(".").slice(0, MAX_PATH_LENGTH);
}

/** Status kit will have answered with: the error's own, 400 for validation, else 500. */
function failureStatus(caught: ServerErrorLike): number | undefined {
  if (caught.kind === "validation") return 400;
  if (caught.kind === "unknown") return 500;
  const status = isRecord(caught.error) ? caught.error.status : undefined;
  return typeof status === "number" ? status : undefined;
}

/** One `debug` line naming the call and the failing field paths; never values or messages. */
function logValidationFailure(caught: ServerErrorLike): void {
  bestEffort(() => {
    const scope = caught.event.locals.scope;
    if (scope === undefined) return;
    const { file, name } = caught.remote ?? {};
    const call =
      file !== undefined && name !== undefined ? `${file}/${name}` : caught.event.route.id;
    const issues = (caught.issues ?? []).slice(0, MAX_ISSUES).map((issue) => fieldPath(issue.path));
    scope.resolve(LoggerToken).debug("remote validation failed", { call, issues });
  });
}

/** Captures the error in telemetry; a failed capture is logged as a warning. */
function captureServerError(scope: Scope, caught: ServerErrorLike, status?: number): void {
  bestEffort(() => {
    try {
      scope.resolve(WebTelemetryToken).captureError(caught.error, status);
    } catch (error) {
      scope.resolve(LoggerToken).warn("server error not captured", {
        route: caught.event.route.id,
        error: errorName(error),
      });
    }
  });
}

function logServerError(scope: Scope, caught: ServerErrorLike, status?: number): void {
  bestEffort(() => {
    const message =
      caught.error instanceof Error
        ? caught.error.message
        : String((isRecord(caught.error) ? caught.error.message : undefined) ?? caught.error);
    scope
      .resolve(LoggerToken)
      .error("unexpected server error", { status, route: caught.event.route.id, message });
  });
}

/**
 * Reports an unexpected error on the active request span: captures it and logs it at `error` level
 * (status, route id, message; no stack or URL). App errors (`error()`), validation errors and framework errors below
 * 500 are deliberate responses and are skipped. Never throws.
 */
export function reportServerError(caught: ServerErrorLike): void {
  const failure = failureStatus(caught);
  if (failure !== undefined) caught.event.locals.remoteFailure = { status: failure };
  if (caught.kind === "validation") return logValidationFailure(caught);
  if (caught.kind === "app") return;
  bestEffort(() => {
    const scope = caught.event.locals.scope;
    if (scope === undefined) return;
    const errorStatus = isRecord(caught.error) ? caught.error.status : undefined;
    const status =
      caught.kind === "unknown" || typeof errorStatus !== "number" ? undefined : errorStatus;
    if (status !== undefined && status < 500) return;
    captureServerError(scope, caught, status);
    logServerError(scope, caught, status);
  });
}
