import type { SecretOrigin, SecretSource } from "../../src/ports.ts";

export class InMemorySecretSource implements SecretSource {
  readonly requested: string[] = [];
  constructor(
    private readonly values: Record<string, string | { value: string; origin: SecretOrigin }>,
  ) {}

  async get(name: string): Promise<{ value: string; origin: SecretOrigin } | undefined> {
    this.requested.push(name);
    const entry = Object.hasOwn(this.values, name) ? this.values[name] : undefined;
    if (entry === undefined) return undefined;
    const found =
      typeof entry === "string" ? { value: entry, origin: "environment" as const } : entry;
    return found.value === "" ? undefined : found;
  }
}
