import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedSettings } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

const HINT = "Stored as plain text. Put secrets in variables and reference them as ${NAME}.";
const DAEMON = "livespec uses this variable itself; its value would be passed to the server.";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  await seedSettings(screen);
});

test("MCP library management / Add a server", async ({ agent, screen }) => {
  await openPage(screen, "/settings?tab=mcp");
  await expect(screen.getByRole("listitem", "docs")).toBeVisible();
  await agent.act(
    "Open Add a server, enter the name {name}, keep transport stdio, enter the command {command}, enter the variable {variable} and click Add server",
    { params: { name: "notes", command: "/usr/local/bin/notes-mcp", variable: "NOTES_TOKEN" } },
  );
  const row = screen.getByRole("listitem", "notes");
  await expect(row).toContainText("stdio");
  await expect(row).toContainText("NOTES_TOKEN");
  await expect(row).toContainText("Not checked yet.");
});

test("MCP library management / Stored-text hint", async ({ agent, screen }) => {
  await openPage(screen, "/settings?tab=mcp");
  await expect(screen.getByRole("listitem", "docs")).toBeVisible();
  await agent.act("Open Add a server");
  const form = screen.getByRole("form", "Add a server");
  await expect(form.getByLabel("Arguments")).toBeVisible();
  await expect(form.getByText(HINT)).toHaveCount(1);
  await expect(form.getByLabel("Headers")).not.toBeVisible();
  await agent.act("In the Add a server form, select the transport http");
  await expect(form.getByLabel("Headers")).toBeVisible();
  await expect(form.getByText(HINT)).toHaveCount(1);
  await expect(form.getByLabel("Arguments")).not.toBeVisible();
});

test("MCP library management / Daemon variable warning", async ({ agent, screen }) => {
  await openPage(screen, "/settings?tab=mcp");
  await expect(screen.getByRole("listitem", "docs")).toBeVisible();
  await agent.act("Open Add a server and enter the variable {variable} in the Variables field", {
    params: { variable: "LIVESPEC_TELEMETRY_DSN" },
  });
  await expect(screen.getByText(`LIVESPEC_TELEMETRY_DSN: ${DAEMON}`)).toBeVisible();
  await expect(
    screen.getByRole("form", "Add a server").getByRole("button", "Add server"),
  ).toBeEnabled();
});

test("MCP library management / Invalid command is shown on its field", async ({
  agent,
  screen,
}) => {
  await openPage(screen, "/settings?tab=mcp");
  await expect(screen.getByRole("listitem", "docs")).toBeVisible();
  await agent.act(
    "Open Add a server, enter the name {name}, keep transport stdio, enter the command {command} and click Add server",
    { params: { name: "bad", command: "npx" } },
  );
  const form = screen.getByRole("form", "Add a server");
  await expect(form.getByLabel("Command")).toHaveAttribute("aria-invalid", "true");
  await expect(form.getByRole("alert")).toHaveText("command must be an absolute path");
  await expect(screen.getByRole("listitem", "bad")).not.toBeVisible();
});

test("MCP library management / Remove a server", async ({ agent, screen }) => {
  await openPage(screen, "/settings?tab=mcp");
  await expect(screen.getByRole("listitem", "docs")).toBeVisible();
  await agent.act("Click Remove for the server docs and confirm the removal");
  await expect(screen.getByRole("listitem", "docs")).not.toBeVisible();
  await expect(screen.getByRole("listitem", "wiki")).toBeVisible();
});

test("MCP server check / Check lists tools and variable sources", async ({ agent, screen }) => {
  await openPage(screen, "/settings?tab=mcp");
  const row = screen.getByRole("listitem", "docs");
  await expect(row).toBeVisible();
  await agent.act("Click Check for the server docs");
  await expect(row.getByText("ok", { exact: true })).toBeVisible();
  await expect(row).toContainText("search");
  await expect(row).toContainText("fetch");
  await expect(row).toContainText("DOCS_TOKEN: environment");
  await expect(row).toContainText("DOCS_URL: keychain");
});

test("MCP server check / Missing variable is named", async ({ agent, screen }) => {
  await openPage(screen, "/settings?tab=mcp");
  const row = screen.getByRole("listitem", "wiki");
  await expect(row).toBeVisible();
  await agent.act("Click Check for the server wiki");
  await expect(row).toContainText("missing-variable");
  await expect(row).toContainText("WIKI_TOKEN: missing");
});
