import type { Page } from "@playwright/test";

const REMOTE = "/src/lib/features/dev-fixture/remote/fixture.remote.ts";
const ITEM = "/src/lib/features/dialogs/remote/item.remote.ts";
const DRAFT = "/src/lib/features/dialogs/remote/draft.remote.ts";
const DOMAIN = "/src/lib/features/dialogs/domain.ts";

/** `page.evaluate` once the root layout has hydrated (`goto` resolves at `load`, before that). */
async function evaluateReady<A, R>(page: Page, fn: (arg: A) => R | Promise<R>, arg: A): Promise<R> {
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
  // Playwright's `PageFunction<A, R>` takes `Unboxed<A>`, which TypeScript cannot relate to a generic `A`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- generic Unboxed<A> limitation
  return page.evaluate(fn as (arg: unknown) => R | Promise<R>, arg);
}

/** The page must have loaded an app URL first so the dynamic imports resolve against the dev server. */
export async function ensureApp(page: Page): Promise<void> {
  if (page.url() === "about:blank") await page.goto("/");
}

export async function resetFixture(page: Page): Promise<void> {
  await ensureApp(page);
  await evaluateReady(page, (m) => import(m).then((x) => x.resetFixture()), REMOTE);
}

export async function setRelatedRows(page: Page, id: string, count: number): Promise<void> {
  await evaluateReady(
    page,
    ([m, id, count]) => import(m).then((x) => x.setRelatedRows({ id, count })),
    [REMOTE, id, count] as const,
  );
}

export async function fixtureLoads(page: Page): Promise<number> {
  return evaluateReady(page, (m) => import(m).then((x) => x.fixtureLoads()), REMOTE);
}

export async function bumpFixture(page: Page, id: string): Promise<void> {
  await evaluateReady(page, ([m, i]) => import(m).then((x) => x.bumpFixture(i)), [
    REMOTE,
    id,
  ] as const);
}

export async function removeFixture(page: Page, id: string): Promise<void> {
  await evaluateReady(page, ([m, i]) => import(m).then((x) => x.removeFixture(i)), [
    REMOTE,
    id,
  ] as const);
}

/** Bumps the item and reconnects, via `.updates()`, every chunk stream of the page's dialog stack. */
export async function editFixture(page: Page, id: string): Promise<void> {
  await evaluateReady(
    page,
    async ([m, item, domainPath, i]) => {
      const fixture = await import(m);
      const items = await import(item);
      const domain = await import(domainPath);
      const chunks = domain.chunkRefs(
        domain.stackFromUrl(new URL(location.href)),
        domain.MAX_WATCHED_DIALOGS,
      );
      await fixture
        .editFixture(i)
        .updates(...chunks.map((chunk: unknown[]) => items.watchItems([...chunk])));
    },
    [REMOTE, ITEM, DOMAIN, id] as const,
  );
}

export async function seedProject(page: Page): Promise<string> {
  await ensureApp(page);
  return evaluateReady(page, (m) => import(m).then((x) => x.seedProject()), REMOTE);
}

export async function setAttention(page: Page, projectId: string, count: number): Promise<void> {
  await evaluateReady(
    page,
    ([m, projectId, count]) => import(m).then((x) => x.setAttention({ projectId, count })),
    [REMOTE, projectId, count] as const,
  );
}

export async function liveSubscribers(page: Page): Promise<number> {
  return evaluateReady(page, (m) => import(m).then((x) => x.liveSubscribers()), REMOTE);
}

export async function saveDraft(page: Page, key: string, value: unknown): Promise<void> {
  await evaluateReady(
    page,
    ([m, key, value]) => import(m).then((x) => x.saveDraft({ key, value })),
    [DRAFT, key, value] as const,
  );
}

export async function getDraft(page: Page, key: string): Promise<unknown> {
  return evaluateReady(page, ([m, key]) => import(m).then((x) => x.getDraft(key)), [
    DRAFT,
    key,
  ] as const);
}

/** Client-side navigation through kit's own anchor handling, so history grows like a user click. */
export async function navigateInApp(page: Page, href: string): Promise<void> {
  await evaluateReady(
    page,
    (target) => {
      const a = document.createElement("a");
      a.href = target;
      a.textContent = "e2e-nav";
      document.body.append(a);
      a.click();
      a.remove();
    },
    href,
  );
}
