import { describe, expect, test } from "bun:test";
import {
  QueuedForgeRefresher,
  type ShownItem,
} from "../../../apps/web/src/lib/features/references/domain/forge-refresher.ts";

const MINUTE = 60_000;

type Sent = { projectId: string; numbers: number[]; force: boolean; at: number };
type Timer = { at: number; fn: () => void };

const item = (number: number, projectId = "p1"): ShownItem => ({
  projectId,
  kind: "issue",
  number,
});

const settle = () => new Promise<void>((done) => setImmediate(done));

/** A page with a manual clock; `send` is answered at once unless `held` or `failing`. */
function page() {
  const state = { now: 1_000_000, visible: true, held: false, failing: false };
  const timers = new Set<Timer>();
  const sent: Sent[] = [];
  const answers: (() => void)[] = [];
  const rejections: ((cause: Error) => void)[] = [];
  const refresher = new QueuedForgeRefresher({
    now: () => state.now,
    schedule: (fn, ms) => {
      const timer = { at: state.now + ms, fn };
      timers.add(timer);
      return () => void timers.delete(timer);
    },
    visible: () => state.visible,
    send: (projectId, items, force) => {
      sent.push({ projectId, numbers: items.map((i) => i.number), force, at: state.now });
      if (state.failing) return Promise.reject(new Error("404"));
      if (!state.held) return Promise.resolve();
      return new Promise((answer, reject) => {
        answers.push(answer);
        rejections.push(reject);
      });
    },
  });
  async function advance(ms: number) {
    const end = state.now + ms;
    for (;;) {
      await settle();
      const [next] = [...timers].filter((t) => t.at <= end).toSorted((a, b) => a.at - b.at);
      if (next === undefined) break;
      timers.delete(next);
      state.now = next.at;
      next.fn();
    }
    state.now = end;
    await settle();
  }
  /** Shows the items and reports each as resolved with `due`. */
  function chips(due: boolean, ...items: ShownItem[]) {
    const releases = items.map((shown) => refresher.show(shown));
    for (const shown of items) refresher.resolved(shown, due);
    return releases;
  }
  async function hide() {
    state.visible = false;
    await settle();
  }
  async function show() {
    state.visible = true;
    refresher.woke();
    await advance(0);
  }
  const numbers = () => sent.map((s) => s.numbers);
  return {
    refresher,
    state,
    timers,
    sent,
    answers,
    rejections,
    advance,
    chips,
    hide,
    show,
    numbers,
  };
}

describe("forge refresher", () => {
  test("due items go out together at once", async () => {
    const p = page();
    p.chips(true, item(1), item(2), item(3));
    await p.advance(0);
    expect(p.numbers()).toEqual([[1, 2, 3]]);
    expect(p.sent[0]?.force).toBe(false);
  });

  test("Visible page refreshes every minute", async () => {
    const p = page();
    p.chips(true, item(1), item(2), item(3));
    await p.advance(MINUTE - 1);
    expect(p.sent).toHaveLength(1);
    await p.advance(1);
    expect(p.numbers()).toEqual([
      [1, 2, 3],
      [1, 2, 3],
    ]);
  });

  test("the minute runs from the answer", async () => {
    const p = page();
    p.state.held = true;
    p.chips(true, item(1));
    await p.advance(5_000);
    p.answers[0]?.();
    await p.advance(MINUTE - 1);
    expect(p.sent).toHaveLength(1);
    await p.advance(1);
    expect(p.sent).toHaveLength(2);
  });

  test("Only fresh copies are shown", async () => {
    const p = page();
    p.chips(false, item(1), item(2), item(3));
    await p.advance(MINUTE - 1);
    expect(p.sent).toEqual([]);
    await p.advance(1);
    expect(p.numbers()).toEqual([[1, 2, 3]]);
  });

  test("fresh chips resolved after they were shown are asked together", async () => {
    const p = page();
    const shown = [item(1), item(2), item(3)];
    for (const next of shown) {
      p.refresher.show(next);
      p.state.now += 3;
    }
    p.state.now += 2_000;
    for (const next of shown) p.refresher.resolved(next, false);
    await p.advance(2 * MINUTE - 1);
    expect(p.numbers()).toEqual([[1, 2, 3]]);
  });

  test("Hidden page asks nothing", async () => {
    const p = page();
    p.chips(true, item(1));
    await p.advance(0);
    await p.hide();
    await p.advance(10 * MINUTE);
    expect(p.sent).toHaveLength(1);
    await p.show();
    expect(p.numbers()).toEqual([[1], [1]]);
    await p.advance(MINUTE);
    expect(p.sent).toHaveLength(3);
  });

  test("a page shown again within a minute keeps refreshing", async () => {
    const p = page();
    p.chips(true, item(1));
    await p.advance(0);
    await p.hide();
    await p.advance(10_000);
    await p.show();
    expect(p.sent).toHaveLength(1);
    await p.advance(2 * MINUTE);
    expect(p.sent.length).toBeGreaterThan(1);
  });

  test("Page opened in the background", async () => {
    const p = page();
    p.state.visible = false;
    p.chips(true, item(1));
    await p.advance(10_000);
    expect(p.sent).toEqual([]);
    await p.show();
    expect(p.numbers()).toEqual([[1]]);
  });

  test("Failing forge is not asked in a loop", async () => {
    const p = page();
    p.chips(true, item(1));
    await p.advance(0);
    p.refresher.resolved(item(1), true);
    await p.advance(MINUTE - 1);
    expect(p.sent).toHaveLength(1);
    await p.advance(1);
    expect(p.sent).toHaveLength(2);
  });

  test("a rejected send is retried after a minute and no sooner", async () => {
    const p = page();
    p.state.failing = true;
    p.chips(true, item(1));
    await p.advance(0);
    p.refresher.resolved(item(1), true);
    p.refresher.woke();
    await p.advance(MINUTE - 1);
    expect(p.sent).toHaveLength(1);
    await p.advance(1);
    expect(p.sent).toHaveLength(2);
  });

  test("a chip shown again within the minute is not asked for again", async () => {
    const p = page();
    const [release] = p.chips(true, item(1));
    await p.advance(0);
    release?.();
    p.chips(true, item(1));
    await p.advance(0);
    expect(p.sent).toHaveLength(1);
  });

  test("a chip mounted again does not postpone the refresh", async () => {
    const p = page();
    let [release] = p.chips(false, item(1));
    for (let n = 0; n < 3; n += 1) {
      await p.advance(20_000);
      release?.();
      [release] = p.chips(false, item(1));
    }
    expect(p.numbers()).toEqual([[1]]);
  });

  test("a chip shown again long after it was asked for is asked at once", async () => {
    const p = page();
    const [release] = p.chips(true, item(1));
    await p.advance(0);
    release?.();
    await p.advance(5 * MINUTE);
    p.chips(false, item(1));
    await p.advance(0);
    expect(p.numbers()).toEqual([[1], [1]]);
  });

  test("two chips of an old item shown again send it once, at once", async () => {
    const p = page();
    const [release] = p.chips(true, item(1));
    await p.advance(0);
    release?.();
    await p.advance(5 * MINUTE);
    p.chips(false, item(1));
    p.chips(false, item(1));
    await p.advance(0);
    expect(p.numbers()).toEqual([[1], [1]]);
  });

  test("a fresh chip shown again within the minute is not sent", async () => {
    const p = page();
    const [release] = p.chips(true, item(1));
    await p.advance(0);
    release?.();
    await p.advance(MINUTE - 1);
    p.chips(false, item(1));
    await p.advance(0);
    expect(p.sent).toHaveLength(1);
  });

  test("a send that never settles does not stop the refreshing", async () => {
    const p = page();
    p.state.held = true;
    p.chips(true, item(1));
    await p.advance(30_000 + MINUTE - 1);
    expect(p.sent).toHaveLength(1);
    await p.advance(1);
    expect(p.sent).toHaveLength(2);
  });

  test("the next batch goes out when a send is given up", async () => {
    const p = page();
    p.state.held = true;
    p.chips(true, item(1, "p1"), item(2, "p2"));
    await p.advance(29_999);
    expect(p.sent).toHaveLength(1);
    await p.advance(1);
    expect(p.sent.map((s) => s.projectId)).toEqual(["p1", "p2"]);
  });

  test("a late rejection of a given up send starts nothing", async () => {
    const p = page();
    p.state.held = true;
    p.chips(true, item(1));
    await p.advance(30_000);
    const pending = p.timers.size;
    p.rejections[0]?.(new Error("late"));
    await p.advance(0);
    expect(p.timers.size).toBe(pending);
    expect(p.sent).toHaveLength(1);
  });

  test("a normal send leaves no timer when nothing is shown", async () => {
    const p = page();
    const releases = p.chips(true, item(1));
    await p.advance(0);
    for (const release of releases) release();
    expect(p.timers.size).toBe(0);
  });

  test("a chip resolved fresh again does not postpone its refresh", async () => {
    const p = page();
    p.state.held = true;
    p.chips(true, item(1));
    await p.advance(5_000);
    p.answers[0]?.();
    p.refresher.resolved(item(1), false);
    await p.advance(56_000);
    p.refresher.resolved(item(1), false);
    await p.advance(4_000);
    expect(p.sent).toHaveLength(2);
  });

  test("Return from the forge page", async () => {
    const p = page();
    p.chips(false, item(12), item(13));
    p.refresher.opened(item(12));
    await p.hide();
    await p.advance(5_000);
    await p.show();
    expect(p.sent).toMatchObject([{ numbers: [12], force: true }]);
    await p.show();
    expect(p.sent).toHaveLength(1);
  });

  test("Return without having opened a link", async () => {
    const p = page();
    p.chips(true, item(1));
    await p.advance(0);
    await p.advance(30_000);
    await p.show();
    expect(p.sent).toHaveLength(1);
  });

  test("an opened item no longer shown is not sent", async () => {
    const p = page();
    const [release] = p.chips(false, item(12));
    p.refresher.opened(item(12));
    release?.();
    await p.show();
    p.chips(false, item(12));
    await p.show();
    expect(p.sent).toEqual([]);
  });

  test("150 items give two sends, the second after the first was answered", async () => {
    const p = page();
    p.state.held = true;
    p.chips(true, ...Array.from({ length: 150 }, (_, n) => item(n + 1)));
    await p.advance(0);
    expect(p.sent.map((s) => s.numbers.length)).toEqual([100]);
    p.answers[0]?.();
    await p.advance(0);
    expect(p.sent.map((s) => s.numbers.length)).toEqual([100, 50]);
  });

  test("two projects give two sends, one after another", async () => {
    const p = page();
    p.state.held = true;
    p.chips(true, item(1, "p1"), item(2, "p2"));
    await p.advance(0);
    expect(p.sent.map((s) => s.projectId)).toEqual(["p1"]);
    p.answers[0]?.();
    await p.advance(0);
    expect(p.sent.map((s) => s.projectId)).toEqual(["p1", "p2"]);
  });

  test("an item shown by two chips is sent once and stays until both are gone", async () => {
    const p = page();
    const [first] = p.chips(true, item(1));
    const [second] = p.chips(true, item(1));
    await p.advance(0);
    expect(p.numbers()).toEqual([[1]]);
    first?.();
    first?.();
    await p.advance(MINUTE);
    expect(p.numbers()).toEqual([[1], [1]]);
    second?.();
    expect(p.timers.size).toBe(0);
    await p.advance(2 * MINUTE);
    expect(p.sent).toHaveLength(2);
  });

  test("no timer is left when nothing is shown", async () => {
    const p = page();
    p.state.held = true;
    const releases = p.chips(true, item(1));
    await p.advance(0);
    for (const release of releases) release();
    p.answers[0]?.();
    await p.advance(0);
    expect(p.timers.size).toBe(0);
  });

  test("a new due chip every 30 seconds does not starve an older one", async () => {
    const p = page();
    p.chips(false, item(1));
    for (let n = 2; n <= 6; n += 1) {
      await p.advance(30_000);
      p.chips(true, item(n));
      await p.advance(0);
    }
    const asked = p.sent.filter((s) => s.numbers.includes(1)).map((s) => s.at - 1_000_000);
    expect(asked).toEqual([MINUTE, 2 * MINUTE]);
  });
});
