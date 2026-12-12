import { isRecord } from "@livespec/contracts";
import { parseJson } from "../parse-json.ts";

/** The `message` field of a REST error body. */
export function messageOf(text: string): string {
  const parsed = parseJson(text);
  if (parsed.ok && isRecord(parsed.value)) {
    const message = parsed.value["message"];
    if (typeof message === "string") return message;
  }
  return "no message";
}
