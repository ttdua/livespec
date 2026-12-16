import type { AuthContext } from "@earendil-works/pi-ai";

/**
 * Auth context that sees no environment variable and no file, so a `Models` built with it takes
 * credentials only from its credential store, never from the machine (`OPENAI_API_KEY`, `~/.aws`, `~/.pi`).
 */
export const isolatedAuthContext: AuthContext = {
  env: async () => undefined,
  fileExists: async () => false,
};
