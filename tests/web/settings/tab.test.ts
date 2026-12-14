import { expect, test } from "bun:test";
import {
  DEFAULT_TAB,
  parseTab,
  SETTINGS_TABS,
  tabSearch,
} from "../../../apps/web/src/lib/features/settings/domain/tab.ts";

const params = (search: string) => new URLSearchParams(search);

test("a known tab is read from ?tab=", () => {
  for (const tab of SETTINGS_TABS) expect(parseTab(params(`tab=${tab}`))).toBe(tab);
});

test("an unknown, empty or missing tab is the app tab", () => {
  expect(parseTab(params("tab=nope"))).toBe(DEFAULT_TAB);
  expect(parseTab(params("tab="))).toBe(DEFAULT_TAB);
  expect(parseTab(params(""))).toBe("app");
});

test("tabs are ordered App, Skills, MCP servers and the default tab has no search", () => {
  expect(SETTINGS_TABS).toEqual(["app", "skills", "mcp"]);
  expect(tabSearch("app")).toBe("");
  expect(tabSearch("mcp")).toBe("?tab=mcp");
});
