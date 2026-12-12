import { parseArgs } from "node:util";
import { err, ok, type Result } from "@livespec/contracts";
import type { ConfigIssue } from "../errors.ts";
import { FIELDS, fieldPath, type Field } from "../fields.ts";

type ArgvSettings = { port?: number; open?: false };

const PORT_FIELD: Field = (() => {
  const field = FIELDS.find((f) => f.section === "server" && f.prop === "port");
  if (!field) throw new Error("config field table has no server.port");
  return field;
})();

/** Reads `--port <n>` and `--no-open`; a repeated flag takes the last value. */
export function readArgv(argv: readonly string[]): Result<ArgvSettings, ConfigIssue[]> {
  let values: { port?: string; "no-open"?: boolean };
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: { port: { type: "string" }, "no-open": { type: "boolean" } },
      strict: true,
      allowPositionals: false,
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "invalid arguments";
    return err([{ source: "argv", path: "", message }]);
  }

  const settings: ArgvSettings = {};
  if (values["no-open"] === true) settings.open = false;
  if (values.port !== undefined) {
    const field = PORT_FIELD;
    const parsed = field.fromString(values.port);
    if (!parsed.ok) {
      return err([{ source: "--port", path: fieldPath(field), message: parsed.error }]);
    }
    if (typeof parsed.value !== "number")
      throw new Error("config field server.port is not numeric");
    settings.port = parsed.value;
  }
  return ok(settings);
}
