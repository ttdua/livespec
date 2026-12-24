import { expect, test } from "bun:test";
import { SETTINGS_PAGES } from "../../../apps/web/src/lib/features/settings/domain/settings-pages.ts";

test("the settings pages have their own paths, in navigation order", () => {
  expect(SETTINGS_PAGES).toEqual([
    { path: "/settings", label: "App" },
    { path: "/settings/pools", label: "Pools" },
    { path: "/settings/deciders", label: "Deciders" },
    { path: "/settings/skills", label: "Skills" },
    { path: "/settings/mcp", label: "MCP servers" },
  ]);
});
