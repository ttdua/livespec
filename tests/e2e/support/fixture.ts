import type { Page } from "@playwright/test";

const REMOTE = "/src/lib/features/dev-fixture/remote/fixture.remote.ts";
const ITEM = "/src/lib/features/dialogs/remote/item.remote.ts";
const DRAFT = "/src/lib/features/dialogs/remote/draft.remote.ts";

/** The page must have loaded an app URL first so the dynamic imports resolve against the dev server. */
export async function ensureApp(page: Page): Promise<void> {
  if (page.url() === "about:blank") await page.goto("/");
}

export async function resetFixture(page: Page): Promise<void> {
  await ensureApp(page);
  await page.evaluate((m) => import(m).then((x) => x.resetFixture()), REMOTE);
}

export async function bumpFixture(page: Page, id: string): Promise<void> {
  await page.evaluate(([m, i]) => import(m!).then((x) => x.bumpFixture(i)), [REMOTE, id]);
}

export async function removeFixture(page: Page, id: string): Promise<void> {
  await page.evaluate(([m, i]) => import(m!).then((x) => x.removeFixture(i)), [REMOTE, id]);
}

/** Bumps the item and reconnects its `watchItem` stream through `.updates()`. */
export async function editFixture(page: Page, id: string): Promise<void> {
  await page.evaluate(
    async ([m, item, i]) => {
      const fixture = await import(m!);
      const items = await import(item!);
      await fixture.editFixture(i).updates(items.watchItem({ kind: "fixture", id: i }));
    },
    [REMOTE, ITEM, id],
  );
}

export async function seedProject(page: Page): Promise<string> {
  await ensureApp(page);
  return page.evaluate((m) => import(m).then((x) => x.seedProject()), REMOTE);
}

export async function setAttention(page: Page, projectId: string, count: number): Promise<void> {
  await page.evaluate(
    ([m, projectId, count]) => import(m as string).then((x) => x.setAttention({ projectId, count })),
    [REMOTE, projectId, count] as const,
  );
}

export async function liveSubscribers(page: Page): Promise<number> {
  return page.evaluate((m) => import(m).then((x) => x.liveSubscribers()), REMOTE);
}

export async function saveDraft(page: Page, key: string, value: unknown): Promise<void> {
  await page.evaluate(([m, key, value]) => import(m as string).then((x) => x.saveDraft({ key, value })), [
    DRAFT,
    key,
    value,
  ] as const);
}

export async function getDraft(page: Page, key: string): Promise<unknown> {
  return page.evaluate(([m, key]) => import(m).then((x) => x.getDraft(key)), [DRAFT, key] as const);
}
