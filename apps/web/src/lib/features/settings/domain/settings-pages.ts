/** The app settings pages, in navigation order. */
export const SETTINGS_PAGES = [
  { path: "/settings", label: "App" },
  { path: "/settings/pools", label: "Pools" },
  { path: "/settings/deciders", label: "Deciders" },
  { path: "/settings/skills", label: "Skills" },
  { path: "/settings/mcp", label: "MCP servers" },
] as const;
