import { describe, expect, test } from "bun:test";
import type { RequestTracker, TrackedRequest, WebScreen } from "@e2e-dev/web";
import {
  finishedBodies,
  keptRequests,
  openRequests,
  remoteNames,
} from "../e2e/support/tracking.ts";

const request = (url: string, type: string, body: string): TrackedRequest =>
  ({
    url,
    state: "responded",
    response: { headers: { "content-type": type }, text: () => Promise.resolve(body) },
  }) as unknown as TrackedRequest;

const unanswered = (url: string, state: "pending" | "failed"): TrackedRequest =>
  ({ url, state }) as unknown as TrackedRequest;

const tracker = (requests: TrackedRequest[], count = requests.length): RequestTracker =>
  ({ count, requests: () => requests }) as unknown as RequestTracker;

/** A screen whose page lists `finished` as its resource timing entries. */
const screen = (finished: string[] | null): WebScreen =>
  ({ evaluate: () => Promise.resolve(finished) }) as unknown as WebScreen;

const json = request("http://app/a", "application/json", "a");
const ended = request("http://app/ended", "text/event-stream", "b");
const open = request("http://app/open", "text/event-stream", "c");

describe("finishedBodies", () => {
  test("names every stream it treats as open, one item per request", async () => {
    const requests = [json, ended, open, open];
    expect(await finishedBodies(screen(["http://app/ended"]), tracker(requests))).toEqual({
      bodies: ["a", "b"],
      skipped: ["http://app/open", "http://app/open"],
      pending: [],
      failed: [],
    });
  });
  test("skips nothing when there is no stream", async () => {
    expect(await finishedBodies(screen(null), tracker([json]))).toEqual({
      bodies: ["a"],
      skipped: [],
      pending: [],
      failed: [],
    });
  });
  test("names every pending request, one item per request", async () => {
    const slow = unanswered("http://app/slow", "pending");
    expect(await finishedBodies(screen(null), tracker([slow, json, slow]))).toMatchObject({
      bodies: ["a"],
      pending: ["http://app/slow", "http://app/slow"],
      failed: [],
    });
  });
  test("names every failed request, one item per request", async () => {
    const lost = unanswered("http://app/lost", "failed");
    expect(await finishedBodies(screen(null), tracker([lost, json, lost]))).toMatchObject({
      bodies: ["a"],
      pending: [],
      failed: ["http://app/lost", "http://app/lost"],
    });
  });
  test("throws when the tracker has dropped requests", async () => {
    await expect(finishedBodies(screen([]), tracker([json], 2001))).rejects.toThrow(
      "keeps only 1 of 2001 requests",
    );
  });
});

describe("keptRequests", () => {
  test("returns every recorded request", () => {
    expect(keptRequests(tracker([json, ended]))).toEqual([json, ended]);
  });
  test("throws when the tracker has dropped requests, so a count cannot stop growing", () => {
    expect(() => keptRequests(tracker([json], 2001))).toThrow("keeps only 1 of 2001 requests");
  });
});

describe("remoteNames", () => {
  const remote = request("http://app/_app/remote/h/watchItems", "application/json", "");
  test("names the remote functions in request order", () => {
    expect(remoteNames(tracker([remote, json, remote]))).toEqual(["watchItems", "watchItems"]);
  });
  test("throws when the tracker has dropped requests", () => {
    expect(() => remoteNames(tracker([remote], 2001))).toThrow("keeps only 1 of 2001 requests");
  });
});

describe("openRequests", () => {
  test("names one of two requests to a URL when only one has finished", async () => {
    const requests = [open, open];
    expect(await openRequests(screen(["http://app/open"]), tracker(requests))).toEqual([
      "http://app/open",
    ]);
  });
  test("does not treat a failed request as open", async () => {
    const lost = unanswered("http://app/lost", "failed");
    const slow = unanswered("http://app/slow", "pending");
    expect(await openRequests(screen([]), tracker([lost, slow]))).toEqual(["http://app/slow"]);
  });
  test("throws when the tracker has dropped requests", async () => {
    await expect(openRequests(screen([]), tracker([json], 2001))).rejects.toThrow(
      "keeps only 1 of 2001 requests",
    );
  });
});
