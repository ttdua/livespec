import type { Logger } from "@livespec/contracts";
import type { Keychain, SecretSource } from "../ports.ts";

const KEYCHAIN_SERVICE = "livespec";

/** Reads a secret from the environment first, then the keychain; empty counts as missing. */
export function envThenKeychain(o: {
  env: Readonly<Record<string, string | undefined>>;
  keychain: Keychain;
  logger: Logger;
}): SecretSource {
  const warned = new Set<string>();
  return {
    async get(name) {
      const fromEnv = o.env[name];
      if (fromEnv !== undefined && fromEnv !== "") return { value: fromEnv, origin: "environment" };
      try {
        const stored = await o.keychain.get({ service: KEYCHAIN_SERVICE, name });
        return stored === null || stored === "" ? undefined : { value: stored, origin: "keychain" };
      } catch {
        if (!warned.has(name)) {
          warned.add(name);
          o.logger.warn(`keychain unavailable for ${name}`, { variable: name });
        }
        return undefined;
      }
    },
  };
}
