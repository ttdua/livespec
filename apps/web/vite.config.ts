import adapter from "@livespec/adapter-bun";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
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
