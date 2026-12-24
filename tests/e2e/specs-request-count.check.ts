import { test, type WebFixtures, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { openLoaded } from "./support/loaded-screen.ts";
import { quietFor } from "./support/quiet-window.ts";
import { addCapabilities, getSpecsFailure, seedSpecs } from "./support/specs-seed.ts";
import { openSettled } from "./support/settled-page.ts";
import { measureRequests, untilQuiet } from "./support/tracking.ts";

type Setup = { repo: string; capabilities: number; requirements: number };

/** Opens `path` in a fresh session; returns the remote requests made until the page is quiet. */
async function measure(
  launch: WebFixtures["launch"],
  setup: WebScreen,
  path: string,
  ready: (screen: WebScreen) => Promise<void>,
): Promise<number> {
  const measured = await measureRequests(launch, setup, {
    path,
    ready,
    serviceCalls: () => Promise.resolve(0),
  });
  return measured.requests;
}

async function projectWith(screen: WebScreen, s: Setup): Promise<string> {
  const id = await seedSpecs(screen, s.repo);
  await addCapabilities(screen, id, s.capabilities, s.requirements);
  return id;
}

test("the specs page makes the same requests for 1 and 20 capabilities", async ({
  launch,
  screen,
}) => {
  const counts: number[] = [];
  for (const [repo, capabilities] of [
    ["caps-one", 1],
    ["caps-twenty", 20],
  ] as const) {
    const id = await projectWith(screen, { repo, capabilities, requirements: 1 });
    counts.push(
      await measure(launch, screen, `/projects/${id}/specs`, (page) =>
        expect(page.getByRole("button", /bulk-1\b/)).toBeVisible(),
      ),
    );
  }
  expect(counts[0]).toBeGreaterThan(0);
  expect(counts[1]).toBe(counts[0]);
});

test("a capability dialog makes the same requests for 1 and 20 requirements", async ({
  agent,
  launch,
  screen,
}) => {
  const counts: number[] = [];
  for (const [repo, requirements] of [
    ["reqs-one", 1],
    ["reqs-twenty", 20],
  ] as const) {
    const id = await projectWith(screen, { repo, capabilities: 1, requirements });
    // The first capability's doc id, read from the URL after opening its row.
    await openSettled(screen, `/projects/${id}/specs`);
    await expect(screen.getByRole("button", /bulk-1\b/)).toBeVisible();
    await agent.act("Click the bulk-1 capability in the list");
    await expect(screen.getByRole("dialog")).toBeVisible();
    const docId = new URL(await screen.url()).searchParams.get("d")?.split("~")[1];
    if (docId === undefined) throw new Error("no dialog id in the URL");
    counts.push(
      await measure(
        launch,
        screen,
        `/projects/${id}/specs?d=spec-capability:${id}~${docId}`,
        (page) =>
          expect(
            page
              .getByRole("dialog")
              .last()
              .getByRole("button", `requirement Req ${requirements} living`),
          ).toBeVisible(),
      ),
    );
  }
  expect(counts[0]).toBeGreaterThan(0);
  expect(counts[1]).toBe(counts[0]);
});

test("typing in the glossary search makes no request", async ({ agent, context, screen }) => {
  const id = await seedSpecs(screen, "search-quiet");
  await openLoaded(context, screen, `/projects/${id}/specs`, ["waitingForYou", "watchSpecs"]);
  const search = screen.getByLabel("Search glossary", { exact: false });
  await expect(search).toBeVisible();
  const settling = await context.trackRequests(undefined, { captureBodies: false });
  await untilQuiet(() => settling.count);
  await settling.stop();
  const tracker = await context.trackRequests(undefined, { captureBodies: false });
  await agent.act("Type ca into the Search glossary field");
  await expect(screen.getByRole("button", /Cap\b/)).toBeVisible();
  await agent.act("Replace the text of the Search glossary field with zzz");
  await expect(search).toHaveValue("zzz");
  await quietFor(500, "typing in the glossary search fires no request");
  expect(tracker.requests().map((r) => r.url)).toEqual([]);
  // The tracker does see requests, so the empty list above means something.
  await getSpecsFailure(screen, "no-such-project");
  await expect.poll(() => tracker.count).toBeGreaterThan(0);
});

test("an unknown project rejects getSpecs with 404", async ({ screen }) => {
  await screen.navigate("/");
  const failure = await getSpecsFailure(screen, "no-such-project");
  expect(failure).toEqual({ status: 404, message: "Project not found" });
});
