import type { Credential, CredentialStore } from "@earendil-works/pi-ai";
import { createSerial } from "../../src/server/serial.ts";

/** In-memory API key store with the same contract as `fileCredentialStore`. */
export function inMemoryCredentialStore(initial: Record<string, string> = {}): CredentialStore {
  const serial = createSerial();
  const entries = new Map<string, Credential>(
    Object.entries(initial).map(([id, key]) => [id, { type: "api_key", key }]),
  );
  return {
    read: (id) =>
      serial(async () => {
        const found = entries.get(id);
        return found && { ...found };
      }),
    list: () =>
      serial(async () =>
        [...entries.keys()].map((providerId) => ({ providerId, type: "api_key" })),
      ),
    modify: (id, fn) =>
      serial(async () => {
        const current = entries.get(id);
        const next = await fn(current);
        if (next === undefined) return current;
        if (next.type !== "api_key" || typeof next.key !== "string") {
          throw new Error("orchestrator credentials hold API keys only");
        }
        const stored: Credential = { type: "api_key", key: next.key };
        entries.set(id, stored);
        return stored;
      }),
    delete: (id) =>
      serial(async () => {
        entries.delete(id);
      }),
  };
}
