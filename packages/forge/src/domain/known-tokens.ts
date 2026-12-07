/** Tokens read so far, kept so late error output can still be masked. */
export interface KnownTokens {
  add(token: string): void;
  list(): readonly string[];
  clear(): void;
}

export function createKnownTokens(): KnownTokens {
  const tokens = new Set<string>();
  return {
    add(token) {
      if (token !== "") tokens.add(token);
    },
    list: () => [...tokens],
    clear: () => tokens.clear(),
  };
}
