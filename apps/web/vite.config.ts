import adapter from "@livespec/adapter-bun";
import { sentrySvelteKit } from "@sentry/sveltekit/vite";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { remoteFiles } from "./remote-files-plugin.ts";

const serveTargets: Record<string, string> = {
  "#dev-extensions": fileURLToPath(new URL("./src/dev/extensions.ts", import.meta.url)),
  "#dev-adapters": fileURLToPath(new URL("./src/dev/adapters.server.ts", import.meta.url)),
};

/** Picks the development extensions at build time: the fixture on `vite dev`, nothing in a build. */
function devExtensions(): Plugin {
  let command: "build" | "serve" = "build";
  return {
    name: "livespec:dev-extensions",
    enforce: "pre",
    configResolved: (config) => {
      command = config.command;
    },
    resolveId: (id) => (command === "serve" ? serveTargets[id] : undefined),
  };
}

export default defineConfig({
  plugins: [
    devExtensions(),
    remoteFiles(),
    // Kit 3 needs its resolvers (svelte5 browser tracing, otel api); no uploads, no auto-instrumentation.
    sentrySvelteKit({ autoUploadSourceMaps: false, autoInstrument: false }),
    tailwindcss(),
    sveltekit({
      adapter: adapter({
        entry: "src/main.ts",
        envPrefix: "LIVESPEC_",
        buildOptions: { compile: true, bytecode: true },
      }),
      compilerOptions: { runes: true, experimental: { async: true } },
      experimental: { remoteFunctions: true },
    }),
  ],
});
