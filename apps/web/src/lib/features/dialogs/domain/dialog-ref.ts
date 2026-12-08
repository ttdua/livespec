export type DialogRef = Readonly<{ kind: string; id: string }>;

export const KIND_PATTERN = /^[a-z][a-z0-9-]*$/;

/** Parses `<kind>:<id>`, splitting at the first `:`; `null` when malformed. */
export function parseDialogRef(raw: string): DialogRef | null {
  const sep = raw.indexOf(":");
  if (sep < 0) return null;
  const kind = raw.slice(0, sep);
  const id = raw.slice(sep + 1);
  if (!KIND_PATTERN.test(kind) || id === "") return null;
  return { kind, id };
}

export function formatDialogRef(ref: DialogRef): string {
  return `${ref.kind}:${ref.id}`;
}
