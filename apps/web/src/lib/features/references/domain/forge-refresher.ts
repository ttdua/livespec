import type { ForgeItemKind } from "./views.ts";

export type ShownItem = Readonly<{ projectId: string; kind: ForgeItemKind; number: number }>;

export type ForgeRefresherDeps = Readonly<{
  now: () => number;
  /** Runs `fn` after `ms`; returns its cancel function. */
  schedule: (fn: () => void, ms: number) => () => void;
  visible: () => boolean;
  /** One command: at most 100 items of one project. */
  send: (projectId: string, items: readonly ShownItem[], force: boolean) => Promise<void>;
}>;

/** Keeps the forge items a page shows current, asking for each at most once a minute. */
export interface ForgeRefresher {
  /** The item is shown until the returned function is called; counted per caller. */
  show(item: ShownItem): () => void;
  /**
   * The chip was resolved; `due` as the server said. On the first resolve after the item is
   * shown, an item last asked for at least a minute ago is due whatever `due` says.
   */
  resolved(item: ShownItem, due: boolean): void;
  /** The item's forge page was opened. */
  opened(item: ShownItem): void;
  /** The page became visible or got the focus. */
  woke(): void;
}

const ASK_EVERY_MS = 60_000;
const ITEMS_PER_SEND = 100;
const SEND_LIMIT_MS = 30_000;

type Shown = {
  readonly item: ShownItem;
  readonly since: number;
  count: number;
  due: boolean;
  isResolved: boolean;
};

type Batch = Readonly<{ projectId: string; items: readonly ShownItem[]; force: boolean }>;

const keyOf = ({ projectId, kind, number }: ShownItem) => `${projectId}/${kind}/${number}`;

/**
 * Sends one command at a time. Due items go out in the next task, all shown items a minute
 * after the last answer, and items whose forge page was opened are forced on return. Sends
 * nothing while the page is hidden. A rejected send is ignored, and a send not settled after
 * 30 000 ms is no longer waited for.
 */
export class QueuedForgeRefresher implements ForgeRefresher {
  readonly #deps: ForgeRefresherDeps;
  readonly #shown = new Map<string, Shown>();
  readonly #askedAt = new Map<string, number>();
  readonly #fresh = new Set<string>();
  readonly #opened = new Set<string>();
  readonly #queued = new Set<string>();
  readonly #forced = new Set<string>();
  #cancelTimer: (() => void) | undefined;
  #cancelCollect: (() => void) | undefined;
  #sending = false;

  constructor(deps: ForgeRefresherDeps) {
    this.#deps = deps;
  }

  show(item: ShownItem): () => void {
    const key = keyOf(item);
    const shown = this.#shown.get(key) ?? {
      item,
      since: this.#deps.now(),
      count: 0,
      due: false,
      isResolved: false,
    };
    shown.count += 1;
    this.#shown.set(key, shown);
    this.#keepTimer();
    let released = false;
    return () => {
      if (!released) this.#release(key);
      released = true;
    };
  }

  resolved(item: ShownItem, due: boolean): void {
    const key = keyOf(item);
    const shown = this.#shown.get(key);
    if (shown === undefined) return;
    const askedBefore = this.#askedAt.has(key);
    const isOverdue = askedBefore && this.#mayAsk(key) && (!shown.isResolved || shown.due);
    shown.due = due || isOverdue;
    shown.isResolved = true;
    if (shown.due) this.#fresh.delete(key);
    else if (!askedBefore) this.#fresh.add(key);
    this.#cancelCollect ??= this.#deps.schedule(() => this.#collect(), 0);
  }

  opened(item: ShownItem): void {
    this.#opened.add(keyOf(item));
  }

  woke(): void {
    if (!this.#deps.visible()) return;
    for (const key of this.#opened) if (this.#shown.has(key)) this.#forced.add(key);
    this.#opened.clear();
    for (const [key, { due }] of this.#shown) {
      if (this.#mayAsk(key) && (due || this.#askedAt.has(key))) this.#queued.add(key);
    }
    void this.#pump();
  }

  #release(key: string): void {
    const shown = this.#shown.get(key);
    if (shown === undefined) return;
    shown.count -= 1;
    if (shown.count > 0) return;
    this.#shown.delete(key);
    this.#fresh.delete(key);
    if (this.#shown.size > 0) return;
    this.#stopTimer();
    this.#cancelCollect?.();
    this.#cancelCollect = undefined;
  }

  #mayAsk(key: string): boolean {
    const askedAt = this.#askedAt.get(key);
    return askedAt === undefined || this.#deps.now() - askedAt >= ASK_EVERY_MS;
  }

  #collect(): void {
    this.#cancelCollect = undefined;
    for (const key of this.#fresh) this.#askedAt.set(key, this.#deps.now());
    this.#fresh.clear();
    const someDue = [...this.#shown].some(([key, { due }]) => due && this.#mayAsk(key));
    if (someDue) this.#sendAllOld();
  }

  #sendAllOld(): void {
    if (!this.#deps.visible()) return;
    for (const key of this.#shown.keys()) if (this.#mayAsk(key)) this.#queued.add(key);
    void this.#pump();
  }

  async #pump(): Promise<void> {
    if (this.#sending) return;
    let batch = this.#nextBatch();
    if (batch === undefined) return this.#keepTimer();
    this.#sending = true;
    this.#stopTimer();
    while (batch !== undefined) {
      await this.#sendWithinLimit(batch);
      batch = this.#nextBatch();
    }
    this.#sending = false;
    if (this.#shown.size > 0) this.#startTimer(ASK_EVERY_MS);
  }

  /** Resolves when the send settles or after the limit, and never rejects. */
  async #sendWithinLimit({ projectId, items, force }: Batch): Promise<void> {
    const limit = Promise.withResolvers<void>();
    const cancelLimit = this.#deps.schedule(() => limit.resolve(), SEND_LIMIT_MS);
    const sent = this.#deps.send(projectId, items, force).catch(() => undefined);
    await Promise.race([sent, limit.promise]);
    cancelLimit();
  }

  #nextBatch(): Batch | undefined {
    if (!this.#deps.visible()) {
      this.#queued.clear();
      return undefined;
    }
    return this.#takeBatch(this.#forced, true) ?? this.#takeBatch(this.#queued, false);
  }

  /** Removes up to 100 items of one project from `keys` and counts them as asked now. */
  #takeBatch(keys: Set<string>, force: boolean): Batch | undefined {
    const taken: ShownItem[] = [];
    for (const key of keys) {
      const item = this.#shown.get(key)?.item;
      if (item === undefined || !(force || this.#mayAsk(key))) {
        keys.delete(key);
        continue;
      }
      if (item.projectId !== (taken[0] ?? item).projectId) continue;
      keys.delete(key);
      this.#askedAt.set(key, this.#deps.now());
      taken.push(item);
      if (taken.length === ITEMS_PER_SEND) break;
    }
    const [first] = taken;
    return first === undefined ? undefined : { projectId: first.projectId, items: taken, force };
  }

  /** Starts the timer unless one runs or an answer is awaited. */
  #keepTimer(): void {
    if (this.#cancelTimer !== undefined || this.#sending || this.#shown.size === 0) return;
    const starts = [...this.#shown].map(([key, { since }]) =>
      this.#mayAsk(key) ? since : (this.#askedAt.get(key) ?? since),
    );
    const next = starts.reduce((a, b) => Math.min(a, b)) + ASK_EVERY_MS;
    this.#startTimer(Math.max(0, next - this.#deps.now()));
  }

  #startTimer(ms: number): void {
    this.#stopTimer();
    this.#cancelTimer = this.#deps.schedule(() => {
      this.#cancelTimer = undefined;
      this.#sendAllOld();
    }, ms);
  }

  #stopTimer(): void {
    this.#cancelTimer?.();
    this.#cancelTimer = undefined;
  }
}
