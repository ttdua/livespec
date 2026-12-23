import { expect, test, type Browser, type Page } from "@playwright/test";
import { addCapabilities, getSpecsFailure, seedSpecs, whenHydrated } from "./support/fixture.ts";
import { openLoaded } from "./support/loaded-page.ts";
import { quietFor } from "./support/quiet.ts";

const QUIET_MS = 1000;
const QUIET_SAMPLES = 3;

type Setup = { repo: string; capabilities: number; requirements: number };

/** Resolves once no new remote request (streams included) was made over several samples in a row. */
async function untilQuiet(urls: string[]): Promise<number> {
  let seen = -1;
  let stable = 0;
  await expect
    .poll(
      async () => {
        stable = urls.length === seen ? stable + 1 : 0;
        seen = urls.length;
        return stable;
      },
      { intervals: [QUIET_MS], timeout: 30_000 },
    )
    .toBeGreaterThanOrEqual(QUIET_SAMPLES);
  return urls.length;
}

/** Opens `path` in a fresh context; returns the remote requests made until the page is quiet. */
async function measure(browser: Browser, path: string, ready: (page: Page) => Promise<void>) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const urls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/_app/remote/")) urls.push(r.url());
    });
    await page.goto(path);
    await whenHydrated(page);
    await ready(page);
    return await untilQuiet(urls);
  } finally {
    await context.close();
  }
}

async function projectWith(page: Page, s: Setup): Promise<string> {
  const id = await seedSpecs(page, s.repo);
  await addCapabilities(page, id, s.capabilities, s.requirements);
  return id;
}

test("the specs page makes the same requests for 1 and 20 capabilities", async ({
  browser,
  page,
}) => {
  await page.goto("/");
  const counts: number[] = [];
  for (const [repo, capabilities] of [
    ["caps-one", 1],
    ["caps-twenty", 20],
  ] as const) {
    const id = await projectWith(page, { repo, capabilities, requirements: 1 });
    counts.push(
      await measure(browser, `/projects/${id}/specs`, (p) =>
        expect(p.getByRole("button", { name: /bulk-1\b/ })).toBeVisible(),
      ),
    );
  }
  expect(counts[0]).toBeGreaterThan(0);
  expect(counts[1]).toBe(counts[0]);
});

test("a capability dialog makes the same requests for 1 and 20 requirements", async ({
  browser,
  page,
}) => {
  await page.goto("/");
  const counts: number[] = [];
  for (const [repo, requirements] of [
    ["reqs-one", 1],
    ["reqs-twenty", 20],
  ] as const) {
    const id = await projectWith(page, { repo, capabilities: 1, requirements });
    const docId = await capabilityDocId(page, id);
    counts.push(
      await measure(browser, `/projects/${id}/specs?d=spec-capability:${id}~${docId}`, (p) =>
        expect(
          p
            .getByRole("dialog")
            .last()
            .getByRole("button", { name: `requirement Req ${requirements} living` }),
        ).toBeVisible(),
      ),
    );
  }
  expect(counts[0]).toBeGreaterThan(0);
  expect(counts[1]).toBe(counts[0]);
});

/** The first capability's doc id, read from its row button after opening it. */
async function capabilityDocId(page: Page, projectId: string): Promise<string> {
  await page.goto(`/projects/${projectId}/specs`);
  await whenHydrated(page);
  await page.getByRole("button", { name: /bulk-1\b/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const url = new URL(page.url());
  const dialog = url.searchParams.get("d") ?? "";
  const docId = dialog.split("~")[1];
  if (docId === undefined) throw new Error(`no dialog id in ${page.url()}`);
  return docId;
}

test("typing in the glossary search makes no request", async ({ page }) => {
  const id = await seedSpecs(page, "search-quiet");
  await openLoaded(page, `/projects/${id}/specs`, ["waitingForYou", "watchSpecs"]);
  const search = page.getByLabel("Search glossary");
  await expect(search).toBeVisible();
  const urls: string[] = [];
  await untilQuiet(urls);
  page.on("request", (r) => urls.push(r.url()));
  await search.fill("ca");
  await expect(page.getByRole("button", { name: /Cap\b/ })).toBeVisible();
  await search.fill("zzz");
  await quietFor(page, 500, "typing in the glossary search fires no request");
  expect(urls).toEqual([]);
});

test("an unknown project rejects getSpecs with 404", async ({ page }) => {
  await page.goto("/");
  const failure = await getSpecsFailure(page, "no-such-project");
  expect(failure).toEqual({ status: 404, message: "Project not found" });
});
