/** What the answer form has chosen. */
export type Choice =
  | Readonly<{ kind: "option"; id: string }>
  | Readonly<{ kind: "own" }>
  | Readonly<{ kind: "changes" }>;

const OPTION_PREFIX = "option:";

/** `option:<id>`, `own` or `changes`; the prefix keeps an option id from meaning anything else. */
export const formatChoice = (choice: Choice): string =>
  choice.kind === "option" ? `${OPTION_PREFIX}${choice.id}` : choice.kind;

/** `undefined` for a text `formatChoice` does not write. */
export function parseChoice(raw: string): Choice | undefined {
  if (raw === "own" || raw === "changes") return { kind: raw };
  if (!raw.startsWith(OPTION_PREFIX)) return undefined;
  const id = raw.slice(OPTION_PREFIX.length);
  return id === "" ? undefined : { kind: "option", id };
}
