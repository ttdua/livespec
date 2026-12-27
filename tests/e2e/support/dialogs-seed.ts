import type { WebScreen } from "@e2e-dev/web";
import * as v from "valibot";
import { whenHydrated } from "../../../e2e/pending.ts";
import { REMOTE, callRemote, type RemoteArg } from "./remote-bridge.ts";

const ITEM = "/src/lib/features/dialogs/remote/item.remote.ts";

const DRAFT = "/src/lib/features/dialogs/remote/draft.remote.ts";

const HOOK = "/src/lib/features/dialogs/hooks/use-stack-versions.svelte.ts";

/** The fields of a stored draft. */
type DraftValue = Record<string, RemoteArg>;

export async function setRelatedRows(screen: WebScreen, id: string, count: number): Promise<void> {
  await callRemote(screen, REMOTE, "setRelatedRows", { id, count });
}

export async function fixtureLoads(screen: WebScreen): Promise<number> {
  return v.parse(v.number(), await callRemote(screen, REMOTE, "fixtureLoads"));
}

export async function bumpFixture(screen: WebScreen, id: string): Promise<void> {
  await callRemote(screen, REMOTE, "bumpFixture", id);
}

export async function bumpFixturePanel(screen: WebScreen, id: string): Promise<void> {
  await callRemote(screen, REMOTE, "bumpFixturePanel", id);
}

export async function removeFixture(screen: WebScreen, id: string): Promise<void> {
  await callRemote(screen, REMOTE, "removeFixture", id);
}

/** Bumps the item and reconnects, via `.updates()`, every stream the page's dialog stack watches. */
export async function editFixture(screen: WebScreen, id: string): Promise<void> {
  await whenHydrated(screen);
  await screen.evaluate(
    async (call: { fixture: string; items: string; hook: string; id: string }) => {
      // Each import is untyped at runtime: look the member up and check what it is before using it.
      const member = (source: unknown, name: string): unknown =>
        typeof source === "object" && source !== null
          ? Object.getOwnPropertyDescriptor(source, name)?.value
          : undefined;
      const fn = (source: unknown, name: string): ((...args: unknown[]) => unknown) => {
        const found = member(source, name);
        if (typeof found !== "function") throw new Error(`missing function ${name}`);
        return (...args) => {
          const result: unknown = Reflect.apply(found, source, args);
          return result;
        };
      };

      const items: unknown = await import(/* @vite-ignore */ call.items);
      const fixture: unknown = await import(/* @vite-ignore */ call.fixture);
      const hook: unknown = await import(/* @vite-ignore */ call.hook);
      const streams = fn(hook, "currentWatchArgs")();
      if (!Array.isArray(streams)) throw new Error("currentWatchArgs did not return an array");
      const pending = fn(fixture, "editFixture")(call.id);
      const watchItems = fn(items, "watchItems");
      await fn(pending, "updates")(...streams.map((args: unknown) => watchItems(args)));
      return null;
    },
    { fixture: REMOTE, items: ITEM, hook: HOOK, id },
  );
}

export async function liveSubscribers(screen: WebScreen): Promise<number> {
  return v.parse(v.number(), await callRemote(screen, REMOTE, "liveSubscribers"));
}

export async function saveDraft(screen: WebScreen, key: string, value: DraftValue): Promise<void> {
  await callRemote(screen, DRAFT, "saveDraft", { key, value });
}

export async function getDraft(screen: WebScreen, key: string): Promise<unknown> {
  return callRemote(screen, DRAFT, "getDraft", key);
}
