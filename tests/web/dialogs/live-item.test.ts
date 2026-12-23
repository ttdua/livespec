import { describe, expect, test } from "bun:test";
import {
  liveStep,
  reloadRetryDelay,
  type LiveState,
} from "../../../apps/web/src/lib/features/dialogs/domain/live-item.ts";

const ran = (value: string | null) => ({ value, failures: 0, waited: false });
const failed = (value: string | null, waited: boolean) => ({ value, failures: 1, waited });

const state = (over: Partial<LiveState> = {}): LiveState => ({
  live: true,
  rendered: "1",
  latest: "2",
  tried: undefined,
  busy: false,
  ...over,
});

describe("liveStep", () => {
  test("a live version that differs from the rendered one reloads", () => {
    expect(liveStep(state())).toBe("reload");
    expect(liveStep(state({ tried: ran("1") }))).toBe("reload");
  });

  test("a non-live kind never reloads", () => {
    expect(liveStep(state({ live: false }))).toBe("none");
    expect(liveStep(state({ live: false, latest: null }))).toBe("none");
  });

  test("item newer than the stream: one reload per live value", () => {
    expect(liveStep(state({ rendered: "3", latest: "2", tried: ran("2") }))).toBe("none");
  });

  test("nothing to do while the live version is unknown or already rendered", () => {
    expect(liveStep(state({ latest: undefined }))).toBe("none");
    expect(liveStep(state({ latest: "1" }))).toBe("none");
  });

  test("waits while the item loads or a command of the page covers it", () => {
    expect(liveStep(state({ busy: true }))).toBe("none");
  });

  test("a removed item reloads into Not found, once", () => {
    expect(liveStep(state({ latest: null }))).toBe("reload");
    expect(liveStep(state({ rendered: undefined, latest: null }))).toBe("none");
    expect(liveStep(state({ latest: null, tried: ran(null) }))).toBe("none");
  });

  test("an item that appears after Not found reloads", () => {
    expect(liveStep(state({ rendered: undefined }))).toBe("reload");
  });
});

describe("a failed reload", () => {
  test("is tried again for the same value only once its delay has passed", () => {
    expect(liveStep(state({ tried: failed("2", false) }))).toBe("none");
    expect(liveStep(state({ tried: failed("2", true) }))).toBe("reload");
    expect(liveStep(state({ latest: null, tried: failed(null, true) }))).toBe("reload");
  });

  test("a value that did not fail is never tried again", () => {
    expect(liveStep(state({ tried: { value: "2", failures: 0, waited: true } }))).toBe("none");
  });

  test("its retry waits while busy, and is dropped once the item shows the value", () => {
    expect(liveStep(state({ tried: failed("2", true), busy: true }))).toBe("none");
    expect(liveStep(state({ rendered: "2", tried: failed("2", true) }))).toBe("none");
  });

  test("retries 3 times, after 1, 2 and 4 seconds", () => {
    expect([1, 2, 3, 4].map(reloadRetryDelay)).toEqual([1000, 2000, 4000, undefined]);
  });
});
