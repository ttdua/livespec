import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedFailedEffect, seedSettings } from "./support/seed.ts";

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
});

describe("default config", () => {
  beforeEach(async ({ browser }) => {
    await seedSettings(browser);
  });

  test("App config form / Save the log level", async ({ app, agent, screen }) => {
    await app.open("/settings");
    await expect(screen.getByLabel("Log level")).toBeVisible();
    await agent.act(
      "Choose the log level {level} and click the Save button of the configuration form",
      {
        params: { level: "warn" },
      },
    );
    await expect(screen.getByText("Saved. Restart livespec to apply.")).toBeVisible();
    await app.open("/settings");
    await expect(screen.getByLabel("Log level")).toHaveValue("warn");
  });

  test("App config form / Invalid sample rate is refused", async ({ app, agent, screen }) => {
    await app.open("/settings");
    const rate = screen.getByLabel("Traces sample rate");
    await expect(rate).toBeVisible();
    const before = await rate.inputValue();
    await agent.act(
      "Set Traces sample rate to {rate} and click the Save button of the configuration form",
      {
        params: { rate: "2" },
      },
    );
    await expect(rate).toHaveAttribute("aria-invalid", "true");
    await expect(screen.getByText("Saved. Restart livespec to apply.")).not.toBeVisible();
    await app.open("/settings");
    await expect(screen.getByLabel("Traces sample rate")).toHaveValue(before);
  });

  test("App config form / Saved DSN is not shown again", async ({ app, agent, screen }) => {
    await app.open("/settings");
    await expect(screen.getByLabel("Telemetry DSN")).toBeVisible();
    await agent.act(
      "Enter the Telemetry DSN {dsn} and click the Save button of the configuration form",
      {
        params: { dsn: "https://key@errors.example/1" },
      },
    );
    await expect(screen.getByText("Saved. Restart livespec to apply.")).toBeVisible();
    await app.open("/settings");
    await expect(screen.getByLabel("Telemetry DSN")).toHaveValue("");
    await expect(screen.getByText(/^Set\b/)).toBeVisible();
  });

  test("App settings form / Change the session limit", async ({ app, agent, screen }) => {
    await app.open("/settings");
    await expect(screen.getByLabel("Total sessions")).toBeVisible();
    await agent.act(
      "Set Total sessions to {total} and click the Save button of the App settings form",
      {
        params: { total: "12" },
      },
    );
    await expect(screen.getByLabel("Total sessions")).toHaveValue("12");
    await app.open("/settings");
    await expect(screen.getByLabel("Total sessions")).toHaveValue("12");
  });

  test("App settings form / Change the outbox retention", async ({ app, agent, screen }) => {
    await app.open("/settings");
    await expect(screen.getByLabel("Outbox retention")).toBeVisible();
    await agent.act(
      "Choose {days} for the Outbox retention and click the Save button of the App settings form",
      {
        params: { days: "7 days" },
      },
    );
    await expect(screen.getByLabel("Outbox retention")).toHaveValue("7");
    await app.open("/settings");
    await expect(screen.getByLabel("Outbox retention")).toHaveValue("7");
  });

  test("Failed effects section / No failed effects", async ({ app, screen }) => {
    await app.open("/settings");
    await expect(screen.getByRole("heading", { name: "Failed effects" })).toBeVisible();
    await expect(screen.getByText("No failed effects.")).toBeVisible();
  });

  test("Failed effects section / Failed effect is shown", async ({ app, browser, screen }) => {
    await seedFailedEffect(browser, { key: "fixture:1", lastError: "forge unavailable" });
    await app.open("/settings");
    await expect(screen.getByText("fixture.effect")).toBeVisible();
    await expect(screen.getByText("fixture:1")).toBeVisible();
    await expect(screen.getByText("forge unavailable")).toBeVisible();
    await expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
  });

  test("Failed effects section / Retry runs the effect", async ({
    app,
    agent,
    browser,
    screen,
  }) => {
    await seedFailedEffect(browser, { key: "fixture:1", lastError: "forge unavailable" });
    await app.open("/settings");
    await expect(screen.getByText("fixture:1")).toBeVisible();
    await agent.act("Click the Retry button of the failed effect fixture:1");
    await expect(screen.getByText("No failed effects.")).toBeVisible();
    await app.open("/settings");
    await expect(screen.getByText("No failed effects.")).toBeVisible();
  });

  test("App settings form / Shaping limit above the total is refused", async ({
    app,
    agent,
    screen,
  }) => {
    await app.open("/settings");
    const total = screen.getByLabel("Total sessions");
    await expect(total).toBeVisible();
    const before = await total.inputValue();
    await agent.act(
      "Set Total sessions to {total}, set Shaping sessions to {shaping} and click the Save button of the App settings form",
      { params: { total: "8", shaping: "9" } },
    );
    await expect(screen.getByLabel("Shaping sessions")).toHaveAttribute("aria-invalid", "true");
    await app.open("/settings");
    await expect(screen.getByLabel("Total sessions")).toHaveValue(before);
  });
});

describe("stored DSN", () => {
  beforeEach(async ({ browser }) => {
    await seedSettings(browser, "dsn-stored");
  });

  test("App config form / Clear the DSN", async ({ app, agent, screen }) => {
    await app.open("/settings");
    await expect(screen.getByText(/^Set\b/)).toBeVisible();
    await agent.act("Check Clear DSN and click the Save button of the configuration form");
    await expect(screen.getByText(/^Not set\b/)).toBeVisible();
  });
});
