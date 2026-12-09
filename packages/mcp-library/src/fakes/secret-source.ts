import type { SecretSource } from "../ports.ts";

export class InMemorySecretSource implements SecretSource {
  readonly requested: string[] = [];
  constructor(private readonly values: Record<string, string>) {}

  async get(name: string): Promise<string | undefined> {
    this.requested.push(name);
    const value = Object.hasOwn(this.values, name) ? this.values[name] : undefined;
    return value === "" ? undefined : value;
  }
}
