import {
  domainError,
  err,
  ok,
  type Async,
  type ForgeErrorCode,
  type ForgeItem,
  type ForgeItemSummary,
  type ProjectId,
  type RepoRef,
} from "@livespec/contracts";
import type { ForgeItemsForge } from "../../src/server/ports.ts";

export type HeldRead = Readonly<{
  numbers: readonly number[];
  answer(items: readonly ForgeItem[]): void;
  fail(code: ForgeErrorCode): void;
  throws(): void;
}>;

const REPO: RepoRef = { host: "forge.test", owner: "o", name: "r" };

export const forgeItem = (
  number: number,
  state: ForgeItemSummary["state"] = "open",
  patch: Partial<ForgeItem> = {},
): ForgeItem => ({
  number,
  kind: "issue",
  title: `Item ${number}`,
  body: "",
  state,
  url: `https://forge.test/o/r/issues/${number}`,
  ...patch,
});

/** Lets every queued microtask and ready store query run. */
export const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** A forge whose reads are held back until the test answers them, in any order. */
export class FakeForgeItemsForge implements ForgeItemsForge {
  readonly calls: HeldRead[] = [];
  readonly #waiting: (() => void)[] = [];

  forProject(_projectId: ProjectId): ReturnType<ForgeItemsForge["forProject"]> {
    return Promise.resolve(
      ok({
        repo: REPO,
        forge: {
          getItems: (_repo: RepoRef, numbers: readonly number[]) => this.#hold(numbers),
        },
      }),
    );
  }

  /** The `index`th read, once the forge was asked for it. */
  async call(index: number): Promise<HeldRead> {
    for (;;) {
      const call = this.calls[index];
      if (call !== undefined) return call;
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    }
  }

  async answer(index: number, items: readonly ForgeItem[]): Promise<void> {
    (await this.call(index)).answer(items);
    await flush();
  }

  async fail(index: number, code: ForgeErrorCode = "unavailable"): Promise<void> {
    (await this.call(index)).fail(code);
    await flush();
  }

  async throws(index: number): Promise<void> {
    (await this.call(index)).throws();
    await flush();
  }

  #hold(numbers: readonly number[]): Async<readonly ForgeItem[], ForgeErrorCode> {
    return new Promise((resolve, reject) => {
      this.calls.push({
        numbers,
        answer: (items) => resolve(ok(items)),
        fail: (code) => resolve(err(domainError(code, "arranged"))),
        throws: () => reject(new Error("socket closed")),
      });
      for (const wake of this.#waiting.splice(0)) wake();
    });
  }
}
