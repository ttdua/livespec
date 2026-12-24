import * as v from "valibot";
import { lineList, lines } from "./fields.ts";

/** `Name: value` per line into a record; a line without a colon is an issue on `headers`. */
const headerList = v.pipe(
  v.optional(v.string(), ""),
  v.rawTransform(({ dataset, addIssue, NEVER }) => {
    const headers: Record<string, string> = {};
    for (const line of lines(dataset.value)) {
      const colon = line.indexOf(":");
      if (colon < 1) {
        addIssue({ message: `header line must be "Name: value": ${line}` });
        return NEVER;
      }
      headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
    }
    return headers;
  }),
);

/** Text areas become lists; the library validates names, commands, URLs and variables. */
export const serverFormSchema = v.object({
  originalName: v.optional(v.string()),
  name: v.string(),
  transport: v.picklist(["stdio", "http"]),
  command: v.optional(v.string()),
  args: lineList,
  url: v.optional(v.string()),
  headers: headerList,
  variables: lineList,
});
export type ServerForm = v.InferOutput<typeof serverFormSchema>;

export const serverNameSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(64));
export const serverNameFormSchema = v.object({ name: serverNameSchema });
