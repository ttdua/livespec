import type { Keychain } from "../../src/ports.ts";

export class InMemoryKeychain implements Keychain {
  constructor(
    private readonly entries: Record<string, string> = {},
    private readonly opts: { throws?: boolean } = {},
  ) {}

  async get(q: { service: string; name: string }): Promise<string | null> {
    if (this.opts.throws === true) throw new Error("keychain unavailable");
    const key = `${q.service}/${q.name}`;
    return Object.hasOwn(this.entries, key) ? (this.entries[key] ?? null) : null;
  }
}
