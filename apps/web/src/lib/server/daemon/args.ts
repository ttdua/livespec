import { parseArgs } from "node:util";

export interface DaemonArgs {
  open: boolean;
  port: number | undefined;
}

export class UsageError extends Error {
  readonly exitCode = 2;
}

const PORT_PATTERN = /^[1-9]\d*$/;
const MAX_PORT = 65535;

export function parseDaemonArgs(argv: readonly string[]): DaemonArgs {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        "no-open": { type: "boolean" },
        port: { type: "string" },
      },
      strict: true,
      allowPositionals: false,
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }

  const { values } = parsed;
  return {
    open: values["no-open"] !== true,
    port: values.port === undefined ? undefined : parsePortOption(values.port),
  };
}

function parsePortOption(value: string): number {
  const port = Number(value);
  if (!PORT_PATTERN.test(value) || port > MAX_PORT) {
    throw new UsageError(`Invalid --port value: ${JSON.stringify(value)} (expected 1-${MAX_PORT})`);
  }
  return port;
}
