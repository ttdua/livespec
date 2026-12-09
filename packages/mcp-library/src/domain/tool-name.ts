// Package-internal: not re-exported from the root entry.
const FORBIDDEN_START = /^[+-]/;

/** A name a denial may hold: non-empty, no comma or wildcard, no leading + or -. */
export const isValidToolName = (name: string): boolean =>
  name !== "" && !/[*,]/.test(name) && !FORBIDDEN_START.test(name);
