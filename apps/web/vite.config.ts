import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    sveltekit({
      compilerOptions: { runes: true, experimental: { async: true } },
      experimental: { remoteFunctions: true },
    }),
  ],
});
