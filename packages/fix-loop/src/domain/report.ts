import { err, ok, type Result } from "@livespec/contracts";
import type { UnitReport } from "./attempt.ts";

export type InvalidReport = { readonly paths: readonly string[] };

const TEXT_MAX = 4000;
const ITEMS_MAX = 20;
const ITEM_MAX = 1000;

const isText = (raw: unknown, max: number): raw is string =>
  typeof raw === "string" && raw.length >= 1 && raw.length <= max;

/** Whether `raw` is a question or note: a string of 1 to 4000 characters. */
export function isAgentText(raw: unknown): raw is string {
  return isText(raw, TEXT_MAX);
}

function textList(paths: string[], path: string, raw: unknown): readonly string[] {
  if (!Array.isArray(raw) || raw.length > ITEMS_MAX) {
    paths.push(path);
    return [];
  }
  return raw.flatMap((item: unknown, i) => {
    if (isText(item, ITEM_MAX)) return [item];
    paths.push(`${path}.${i}`);
    return [];
  });
}

const fieldsOf = (raw: unknown): Readonly<Record<string, unknown>> =>
  typeof raw === "object" && raw !== null ? { ...raw } : {};

/** The report, or the dotted paths of what is wrong with it. */
export function parseReport(raw: unknown): Result<UnitReport, InvalidReport> {
  const fields = fieldsOf(raw);
  const paths: string[] = [];
  const notes = fields["notes"];
  if (!isText(notes, TEXT_MAX)) paths.push("notes");
  const discoveries = textList(paths, "discoveries", fields["discoveries"]);
  const testsRun = textList(paths, "testsRun", fields["testsRun"]);
  if (paths.length > 0 || !isText(notes, TEXT_MAX)) return err({ paths });
  return ok({ notes, discoveries, testsRun });
}
