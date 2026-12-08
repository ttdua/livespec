export type ModelIdParts = { readonly provider?: string; readonly model: string };

/** Splits `<provider>/<id>` at the first `/`; a bare id has no provider. */
export function parseModelId(id: string): ModelIdParts {
  const slash = id.indexOf("/");
  if (slash < 0) return { model: id };
  return { provider: id.slice(0, slash), model: id.slice(slash + 1) };
}
