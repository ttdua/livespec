import type {
  RequestTracker,
  TrackedRequest,
  WebContext,
  WebFixtures,
  WebScreen,
} from "@e2e-dev/web";
import { expect } from "e2e";
import { whenHydrated } from "../../../e2e/pending.ts";

const REMOTE_REQUEST = /\/_app\/remote\//;
const QUIET_MS = 1000;
const QUIET_SAMPLES = 3;
const QUIET_TIMEOUT_MS = 30_000;
const TIMING_BUFFER_ENTRIES = 100_000;
const TIMINGS_KEPT = "__resourceTimingsKept";

/**
 * Makes every document the context loads from now on keep all its resource timing entries, which
 * `finishedBodies` reads; Chrome keeps only 250 by default. Call it before the page opens.
 */
export async function keepResourceTimings(context: WebContext): Promise<void> {
  await context.addInitScript(
    ({ entries, marker }: { entries: number; marker: string }) => {
      performance.setResourceTimingBufferSize(entries);
      Reflect.set(window, marker, true);
    },
    { entries: TIMING_BUFFER_ENTRIES, marker: TIMINGS_KEPT },
  );
}

/**
 * Records the remote requests of every screen of `context` from now on, without their bodies.
 * Start it before the page opens, or after `openLoaded`. It counts per context, not per screen, so
 * `context` must hold one screen; open a second one with `launch`.
 */
export async function trackRemote(context: WebContext): Promise<RequestTracker> {
  return context.trackRequests(REMOTE_REQUEST, { captureBodies: false });
}

/** The remote function a request goes to, from `/_app/remote/<hash>/<name>`. */
export const remoteName = (url: string): string | undefined =>
  /\/_app\/remote\/[^/]+\/([A-Za-z]+)/.exec(url)?.[1];

/** The remote functions of the recorded requests, in the order they were sent. */
export const remoteNames = (tracker: RequestTracker): string[] =>
  keptRequests(tracker).flatMap((r) => remoteName(r.url) ?? []);

const isStream = (request: TrackedRequest): boolean =>
  request.response?.headers["content-type"]?.includes("event-stream") === true;

async function bodyOf(request: TrackedRequest): Promise<string> {
  if (request.response === undefined) throw new Error(`${request.url} has no response`);
  return request.response.text();
}

/** URLs of the requests the page of `screen` has finished, one item per finished request. */
async function finishedUrls(screen: WebScreen): Promise<string[]> {
  const finished = await screen.evaluate(
    (marker: string) =>
      Reflect.get(window, marker) === true
        ? performance.getEntriesByType("resource").map((entry) => entry.name)
        : null,
    TIMINGS_KEPT,
  );
  if (finished === null) {
    throw new Error("call keepResourceTimings(context) before the page opens");
  }
  return finished;
}

/** The recorded event streams that have ended; reading one that is still open never returns. */
async function finishedStreams(
  screen: WebScreen,
  streams: readonly TrackedRequest[],
): Promise<Set<TrackedRequest>> {
  if (streams.length === 0) return new Set();
  const finished = await finishedUrls(screen);
  const ended = new Set<TrackedRequest>();
  for (const [url, sameUrl] of Map.groupBy(streams, (r) => r.url)) {
    const done = finished.filter((name) => name === url).length;
    if (done > 0 && done < sameUrl.length) {
      throw new Error(`${url} has both a finished and an open stream; they cannot be told apart`);
    }
    if (done > 0) sameUrl.forEach((r) => ended.add(r));
  }
  return ended;
}

/** All recorded requests; throws when the tracker has seen more than it keeps. */
export function keptRequests(tracker: RequestTracker): TrackedRequest[] {
  const requests = tracker.requests();
  if (tracker.count > requests.length) {
    throw new Error(`the tracker keeps only ${requests.length} of ${tracker.count} requests`);
  }
  return [...requests];
}

/**
 * URLs of the recorded requests whose response has not finished, one item per request, such as the
 * open event streams. A request that failed is not open. The context needs `keepResourceTimings`.
 * A request of an earlier document or of another screen has no timing entry and so looks open.
 */
export async function openRequests(screen: WebScreen, tracker: RequestTracker): Promise<string[]> {
  const sent = keptRequests(tracker).filter((r) => r.state !== "failed");
  const finished = await finishedUrls(screen);
  const open: string[] = [];
  for (const [url, sameUrl] of Map.groupBy(sent, (r) => r.url)) {
    const done = finished.filter((name) => name === url).length;
    open.push(...sameUrl.slice(done).map(() => url));
  }
  return open;
}

export interface FinishedBodies {
  /** The bodies of the recorded responses, in request order. */
  bodies: string[];
  /** The URL of each event stream left out as still open, one item per request. */
  skipped: string[];
  /** The URL of each request still without a response, one item per request. */
  pending: string[];
  /** The URL of each request that failed before a response, one item per request. */
  failed: string[];
}

/**
 * Reads the recorded responses, except the event streams treated as still open: a finished stream
 * of an earlier document or of another screen looks open too, so assert the exact `skipped` set.
 * Requests without a response have no body; they are named in `pending` and `failed`.
 * The tracker must capture bodies. A response that cannot be read throws, and so does a tracker
 * that has seen more requests than it keeps. When there are event streams, the context needs
 * `keepResourceTimings`, and one URL with both a finished and an open stream throws.
 */
export async function finishedBodies(
  screen: WebScreen,
  tracker: RequestTracker,
): Promise<FinishedBodies> {
  const requests = keptRequests(tracker);
  const urlsIn = (state: TrackedRequest["state"]) =>
    requests.filter((r) => r.state === state).map((r) => r.url);
  const answered = requests.filter((r) => r.response !== undefined);
  const ended = await finishedStreams(screen, answered.filter(isStream));
  const open = (r: TrackedRequest) => isStream(r) && !ended.has(r);
  const bodies = await Promise.all(answered.filter((r) => !open(r)).map(bodyOf));
  return {
    bodies,
    skipped: answered.filter(open).map((r) => r.url),
    pending: urlsIn("pending"),
    failed: urlsIn("failed"),
  };
}

interface QuietWindow {
  /** Unchanged samples in a row that count as quiet. */
  samples?: number;
  intervalMs?: number;
}

/**
 * Resolves with the last value once `sample()` has returned it over several samples in a row,
 * compared as JSON.
 */
export async function untilQuiet<T>(
  sample: () => T | Promise<T>,
  { samples = QUIET_SAMPLES, intervalMs = QUIET_MS }: QuietWindow = {},
): Promise<T> {
  let last: { value: T; json: string } | undefined;
  let stable = 0;
  await expect
    .poll(
      async () => {
        const value = await sample();
        const json = JSON.stringify(value);
        stable = json === last?.json ? stable + 1 : 0;
        last = { value, json };
        return stable;
      },
      { intervals: [intervalMs], timeout: QUIET_TIMEOUT_MS },
    )
    .toBeGreaterThanOrEqual(samples);
  if (last === undefined) throw new Error("the quiet window took no sample");
  return last.value;
}

interface Measure {
  path: string;
  /** Resolves once the screen shows the content under test. */
  ready: (screen: WebScreen) => Promise<void>;
  /** Service calls made so far, read through the setup screen. */
  serviceCalls: (setup: WebScreen) => Promise<number>;
  /** Receives the names of the remote requests counted, sorted. */
  named?: (names: string[]) => void;
}

let measurements = 0;

/**
 * Opens `path` in a fresh session; returns the remote requests (streams included) and the service
 * calls made since. Streams never go idle: quiet means no new remote request over several samples
 * in a row.
 */
export async function measureRequests(
  launch: WebFixtures["launch"],
  setup: WebScreen,
  opts: Measure,
): Promise<{ requests: number; serviceCalls: number }> {
  const before = await opts.serviceCalls(setup);
  measurements += 1;
  const session = await launch({ name: `measure-${measurements}` });
  try {
    const tracker = await trackRemote(session);
    await session.screen.navigate(opts.path, { waitUntil: "load" });
    await whenHydrated(session.screen);
    await opts.ready(session.screen);
    await untilQuiet(() => tracker.count);
    opts.named?.(remoteNames(tracker).toSorted());
    return { requests: tracker.count, serviceCalls: (await opts.serviceCalls(setup)) - before };
  } finally {
    await session.dispose();
  }
}
