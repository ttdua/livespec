const serveTargets: Record<string, string> = {
  "#dev-extensions": fileURLToPath(new URL("./src/dev/extensions.ts", import.meta.url)),
  "#dev-adapters": fileURLToPath(new URL("./src/dev/adapters.server.ts", import.meta.url)),
};
