import { expect, test } from "bun:test";
import { lineWriter } from "../../../apps/web/src/lib/server/daemon/output.ts";

test("a line writer appends one newline per message", () => {
  const chunks: string[] = [];
  const write = lineWriter({ write: (chunk: string) => chunks.push(chunk) });
  write("Listening on http://127.0.0.1:1");
  write("");
  expect(chunks).toEqual(["Listening on http://127.0.0.1:1\n", "\n"]);
});
