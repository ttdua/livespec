import adapter from "@livespec/adapter-bun";
import { sentrySvelteKit } from "@sentry/sveltekit/vite";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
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
