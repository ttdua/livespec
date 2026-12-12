import { isRecord } from "@livespec/contracts";
import { gunzipSync, inflateSync } from "node:zlib";

/** One envelope item: its header (`type`, ...) and its payload (JSON when parseable). */
export type EnvelopeItem = { header: Record<string, unknown>; payload: unknown };
export type Envelope = {
  header: Record<string, unknown>;
  items: EnvelopeItem[];
  /** The decoded request body, for leak checks over the whole envelope. */
  raw: string;
};

/** An envelope item reduced to its type and JSON object payload. */
export type Item = { type: string; payload: Record<string, unknown> };

export const itemsOf = (envelopes: Envelope[]): Item[] =>
  envelopes.flatMap((e) =>
    e.items.map((i) => ({
      type: String(i.header.type),
      payload: isRecord(i.payload) ? i.payload : {},
    })),
  );

/** The trace context of an event or transaction payload. */
export type TraceContext = {
  trace_id?: string;
  span_id?: string;
  parent_span_id?: string;
  op?: string;
  status?: string;
  data?: Record<string, unknown>;
};

export const traceOf = (payload: Record<string, unknown>): TraceContext =>
  isRecord(payload.contexts) && isRecord(payload.contexts.trace) ? payload.contexts.trace : {};

const ENVELOPE_PATH = /^\/api\/[^/]+\/envelope\/?$/;

function decodeBody(bytes: Uint8Array, encoding: string | null): Uint8Array {
  if (encoding === "gzip") return gunzipSync(bytes);
  if (encoding === "deflate") return inflateSync(bytes);
  return bytes;
}

const parseObject = (text: string): Record<string, unknown> => {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value)) throw new Error("envelope header is not an object");
  return value;
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

/**
 * Parses a Sentry envelope: a header line, then items of an item-header line and a payload.
 * The payload is `length` bytes when the item header gives one, else the next line.
 */
export function parseEnvelope(bytes: Uint8Array): Envelope {
  const decoder = new TextDecoder();
  let offset = 0;
  const readLine = (): string => {
    const end = bytes.indexOf(0x0a, offset);
    const stop = end === -1 ? bytes.length : end;
    const line = decoder.decode(bytes.subarray(offset, stop));
    offset = stop + 1;
    return line;
  };
  const header = parseObject(readLine());
  const items: EnvelopeItem[] = [];
  while (offset < bytes.length) {
    const line = readLine();
    if (line.trim() === "") continue;
    const itemHeader = parseObject(line);
    let payload: string;
    if (typeof itemHeader.length === "number") {
      payload = decoder.decode(bytes.subarray(offset, offset + itemHeader.length));
      offset += itemHeader.length + 1;
    } else {
      payload = readLine();
    }
    items.push({ header: itemHeader, payload: parseJson(payload) });
  }
  return { header, items, raw: decoder.decode(bytes) };
}

/** A Bun server on 127.0.0.1:0 accepting `POST /api/<id>/envelope/` and keeping the envelopes. */
export async function startFakeIngest(): Promise<{
  dsn: string;
  envelopes(): Envelope[];
  stop(): Promise<void>;
}> {
  const received: Envelope[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (request.method !== "POST" || !ENVELOPE_PATH.test(url.pathname)) {
        return new Response("not found", { status: 404 });
      }
      const body = new Uint8Array(await request.arrayBuffer());
      received.push(parseEnvelope(decodeBody(body, request.headers.get("content-encoding"))));
      return Response.json({});
    },
  });
  return {
    dsn: `http://public@127.0.0.1:${server.port}/1`,
    envelopes: () => [...received],
    stop: () => server.stop(true),
  };
}
