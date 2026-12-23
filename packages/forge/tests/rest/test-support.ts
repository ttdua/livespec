import { domainError, err, ok, type ForgeErrorCode } from "@livespec/contracts";
import type { TokenSource } from "../../src/services/token-source.ts";

/** A scripted answer: a status with optional headers and body, or `"hang"`. */
export type ScriptedAnswer =
  | {
      readonly status: number;
      readonly headers?: Readonly<Record<string, string>>;
      /** A string is sent as is; anything else is sent as JSON. */
      readonly body?: unknown;
    }
  | "hang";

export type RecordedRequest = {
  readonly url: string;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly redirect: RequestRedirect | undefined;
  readonly body: string | undefined;
};

function record(input: string | URL | Request, init: RequestInit | undefined): RecordedRequest {
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((value, key) => {
    headers[key] = value;
  });
  return {
    url: input instanceof Request ? input.url : String(input),
    method: init?.method ?? "GET",
    headers,
    redirect: init?.redirect,
    body: typeof init?.body === "string" ? init.body : undefined,
  };
}

const toError = (reason: unknown): Error =>
  reason instanceof Error ? reason : new Error(String(reason));

function hang(signal: AbortSignal | null | undefined): Promise<Response> {
  return new Promise((_, reject) => {
    const abort = () => reject(toError(signal?.reason));
    if (signal?.aborted === true) abort();
    signal?.addEventListener("abort", abort, { once: true });
  });
}

function respond(answer: Exclude<ScriptedAnswer, "hang">): Response {
  const body =
    answer.body === undefined
      ? null
      : typeof answer.body === "string"
        ? answer.body
        : JSON.stringify(answer.body);
  return new Response(body, {
    status: answer.status,
    ...(answer.headers === undefined ? {} : { headers: answer.headers }),
  });
}

/** A `fetch` that answers from a queue and records every request. An empty queue throws. */
export function scriptedFetch(answers: readonly ScriptedAnswer[]) {
  const queue = [...answers];
  const requests: RecordedRequest[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    requests.push(record(input, init));
    const answer = queue.shift();
    if (answer === undefined) throw new Error("scriptedFetch: no answer left");
    return answer === "hang" ? hang(init?.signal) : respond(answer);
  };
  return { fetch, requests };
}

/** A token read that answers `t1` `reads` times and then fails with `code`. */
export function tokenFailingAfter(reads: number, code: ForgeErrorCode): TokenSource["token"] {
  let left = reads;
  return async () => (left-- > 0 ? ok("t1") : err(domainError(code, "token read failed")));
}
