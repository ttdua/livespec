import {
  domainError,
  err,
  ok,
  type Async,
  type DeciderErrorCode,
  type DeciderPort,
  type DomainError,
  type Logger,
  type Result,
} from "@livespec/contracts";
import type { DeciderEntry } from "../domain/entry.ts";
import { fromAnswers, toQuestions, type WireKind } from "../domain/wire.ts";

export type EnvReader = (name: string) => string | undefined;

export type SystemOneTransport = {
  fetch(url: string, init: RequestInit): Promise<Response>;
};

export const platformTransport: SystemOneTransport = {
  fetch: (url, init) => fetch(url, init),
};

export const MAX_BODY_BYTES = 262144;

type Fail = DomainError<DeciderErrorCode>;
type Outcome = DeciderErrorCode | "ok";

const fail = (code: DeciderErrorCode, message: string): Result<never, Fail> =>
  err(domainError(code, message));

function usableKey(key: string | undefined): key is string {
  return key !== undefined && key !== "" && !/\s/.test(key);
}

/** Reads the body up to the cap; `undefined` when it is too large. */
async function readCapped(
  response: Response,
  hold: (r: ReadableStreamDefaultReader<Uint8Array>) => void,
): Promise<string | undefined> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return undefined;
  if (response.body === null) return "";
  const reader = response.body.getReader();
  hold(reader);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) return undefined;
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

function parseAnswers(text: string): Result<unknown, Fail> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail("invalid-answer", "System One response is not JSON");
  }
  const answers =
    typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)["answers"]
      : undefined;
  if (typeof answers !== "object" || answers === null) {
    return fail("invalid-answer", "System One response has no answers");
  }
  return ok(answers);
}

type Exchange = {
  readonly entry: DeciderEntry;
  readonly key: string;
  readonly transport: SystemOneTransport;
  readonly payload: string;
};

async function exchange(x: Exchange, signal: AbortSignal, hold: Parameters<typeof readCapped>[1]) {
  let response: Response;
  try {
    response = await x.transport.fetch(x.entry.url, {
      method: "POST",
      redirect: "manual",
      signal,
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        authorization: `Bearer ${x.key}`,
      },
      body: x.payload,
    });
  } catch {
    return fail("unavailable", "System One request failed");
  }
  if (response.status < 200 || response.status > 299) {
    await response.body?.cancel().catch(() => {});
    return fail("unavailable", "System One returned a non-success status");
  }
  let text: string | undefined;
  try {
    text = await readCapped(response, hold);
  } catch {
    return fail("unavailable", "System One body could not be read");
  }
  if (text === undefined) return fail("unavailable", "System One body is too large");
  return parseAnswers(text);
}

/** One bounded call: timer, abort and a race so a stalled body cannot hang. */
async function bounded(x: Exchange): Promise<Result<unknown, Fail>> {
  const controller = new AbortController();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<Result<never, Fail>>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      void reader?.cancel().catch(() => {});
      resolve(fail("timeout", "System One request timed out"));
    }, x.entry.timeoutMs);
  });
  try {
    return await Promise.race([exchange(x, controller.signal, (r) => (reader = r)), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

export function createSystemOneDecider(deps: {
  entry: DeciderEntry;
  env: EnvReader;
  transport: SystemOneTransport;
  logger: Logger;
}): DeciderPort {
  const { entry, env, transport, logger } = deps;

  async function ask<K extends WireKind, D>(
    kind: K,
    build: () => Parameters<typeof toQuestions<K>>[1],
    map: (answers: unknown) => Result<D, DomainError<"invalid-answer">>,
  ): Async<D, DeciderErrorCode> {
    const done = (outcome: Outcome, result: Result<D, Fail>): Result<D, Fail> => {
      logger.info("decider call", { entry: entry.id, outcome });
      return result;
    };
    const key = env(entry.keyEnv);
    if (!usableKey(key)) {
      return done("unavailable", fail("unavailable", "System One key is not available"));
    }
    const wire = toQuestions(kind, build());
    const payload = JSON.stringify({ model: entry.model, ...wire });
    const raw = await bounded({ entry, key, transport, payload });
    if (!raw.ok) return done(raw.error.code, raw);
    const mapped = map(raw.value);
    return mapped.ok ? done("ok", mapped) : done("invalid-answer", mapped);
  }

  return {
    decideSession: (r) =>
      ask(
        "session",
        () => r,
        (a) => fromAnswers("session", r, a),
      ),
    decideEffort: (r) =>
      ask(
        "effort",
        () => r,
        (a) => fromAnswers("effort", r, a),
      ),
    decideBuildMode: (r) =>
      ask(
        "build-mode",
        () => r,
        (a) => fromAnswers("build-mode", r, a),
      ),
    scoreModel: (r) =>
      ask(
        "scoring",
        () => r,
        (a) => fromAnswers("scoring", r, a),
      ),
  };
}
