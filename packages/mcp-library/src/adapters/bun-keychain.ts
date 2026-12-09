import type { Keychain } from "../ports.ts";

/** The user's OS keychain through `Bun.secrets`. */
export const bunKeychain: Keychain = {
  get: (q) => Bun.secrets.get({ service: q.service, name: q.name }),
};
