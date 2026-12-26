import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { ensureApp, statusOf } from "./support/remote-bridge.ts";
import { banner, openRequest, radio, region } from "./support/requests-dialog.ts";
import { seedRequest } from "./support/requests-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { remoteNames, trackRemote, untilQuiet } from "./support/tracking.ts";

const REQUESTS = "/src/lib/features/requests/remote/requests.remote.ts";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

test("Unknown request is refused", async ({ screen }) => {
  await ensureApp(screen);
  for (const name of ["getRequest", "getDiscussion"]) {
    expect(await statusOf(screen, REQUESTS, name, "request_nope"), name).toBe(404);
    expect(await statusOf(screen, REQUESTS, name, "not an id"), name).toBe(400);
  }
});

test("Answer updates in the same request", async ({ agent, context, screen }) => {
  const { ids } = await seedRequest(screen, "question");
  await openRequest(screen, ids["request"] ?? "");
  await agent.act("Select the X-Real-IP radio button only; do not click any button");
  await expect(radio(screen, "X-Real-IP")).toBeChecked();
  const settling = await trackRemote(context);
  await untilQuiet(() => settling.count);
  await settling.stop();
  const tracker = await trackRemote(context);
  await agent.act("Click the Submit answer button");
  await expect(region(screen, "Answered")).toContainText("X-Real-IP");
  await untilQuiet(() => tracker.count);
  await expect(banner(screen)).toHaveCount(0);
  const names = remoteNames(tracker);
  expect(names.filter((name) => name === "answerRequest")).toHaveLength(1);
  expect(names).not.toContain("getRequest");
  expect(names).not.toContain("getItem");
});
