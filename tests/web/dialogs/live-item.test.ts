import { describe, expect, test } from "bun:test";
import {
  liveStep,
  type LiveState,
} from "../../../apps/web/src/lib/features/dialogs/domain/live-item.ts";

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
    expect(liveStep(state({ tried: "1" }))).toBe("reload");
  });

  test("a non-live kind never reloads", () => {
    expect(liveStep(state({ live: false }))).toBe("none");
    expect(liveStep(state({ live: false, latest: null }))).toBe("none");
  });

  test("item newer than the stream: one reload per live value", () => {
    expect(liveStep(state({ rendered: "3", latest: "2", tried: "2" }))).toBe("none");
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
    expect(liveStep(state({ latest: null, tried: null }))).toBe("none");
  });

  test("an item that appears after Not found reloads", () => {
    expect(liveStep(state({ rendered: undefined }))).toBe("reload");
  });
});
