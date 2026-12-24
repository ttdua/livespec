import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { fixtureLoads, setRelatedRows } from "./support/dialogs-seed.ts";
import { stubNotification } from "./support/notification-recorder.ts";
import { seedWaitingRequest } from "./support/notifications-seed.ts";
import { seedProject } from "./support/projects-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { measureRequests, remoteNames, trackRemote, untilQuiet } from "./support/tracking.ts";

const ID = "rc";

test("a dialog makes the same requests for 1 and 20 related rows", async ({ launch, screen }) => {
  const measure = async (count: number) => {
    await resetFixture(screen);
    await setRelatedRows(screen, ID, count);
    const { requests, serviceCalls } = await measureRequests(launch, screen, {
      path: `/?d=fixture:${ID}`,
      ready: async (page) => {
        const dialog = page.getByRole("dialog").last();
        await expect(
          page.locator("h2", { within: dialog }).filter({ hasText: `Fixture ${ID}` }),
        ).toBeVisible();
        await expect(dialog.getByText(`Work ${ID} ${count}`)).toBeVisible();
      },
      serviceCalls: fixtureLoads,
    });
    return { requests, loads: serviceCalls };
  };
  const one = await measure(1);
  const twenty = await measure(20);
  expect(one.requests).toBeGreaterThan(0);
  expect(one.loads).toBeGreaterThan(0);
  expect(twenty).toEqual(one);
});

test("Waiting requests do not add calls", async ({ launch, screen }) => {
  const measure = async (count: number) => {
    await resetFixture(screen);
    const id = await seedProject(screen);
    for (let i = 0; i < count; i++) {
      await seedWaitingRequest(screen, {
        projectId: id,
        requestId: `w${i}`,
        ask: `Ask ${i}`,
        whyNow: `Why ${i}`,
      });
    }
    const probe = await launch({ name: `feed-${count}` });
    await stubNotification(probe, "granted");
    const tracker = await trackRemote(probe);
    await probe.screen.navigate(`/projects/${id}`, { waitUntil: "load" });
    await expect(probe.screen).toHaveTitle(new RegExp(`^\\(${count}\\) `));
    await expect(probe.screen.getByText("Notifications on", { exact: false })).toBeVisible();
    await untilQuiet(() => tracker.count);
    const feed = remoteNames(tracker).filter((n) => n.includes("newlyWaiting")).length;
    const total = tracker.count;
    await probe.dispose();
    return { total, feed };
  };
  const one = await measure(1);
  const ten = await measure(10);
  expect(one.feed).toBeGreaterThan(0);
  expect(ten).toEqual(one);
});
