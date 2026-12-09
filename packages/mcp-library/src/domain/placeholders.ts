// Package-internal: not re-exported from the root entry.
const PLACEHOLDER = /\$\{([^}]*)\}/g;

/** Names of the `${NAME}` placeholders in a template, in order. */
export const placeholders = (template: string): string[] =>
  [...template.matchAll(PLACEHOLDER)].map((m) => m[1] ?? "");

/** Replaces each `${NAME}` placeholder with its value, or "" when unknown. */
export const substitutePlaceholders = (template: string, values: ReadonlyMap<string, string>) =>
  template.replace(PLACEHOLDER, (_m, name: string) => values.get(name) ?? "");
