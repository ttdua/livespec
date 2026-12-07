import type { LogFields, LogLevel } from "@livespec/contracts";

/** One log entry before serialization. */
export interface LogEntry {
  time: Date;
  level: LogLevel;
  msg: string;
  fields: LogFields;
}

const UNSERIALIZABLE = "[unserializable]";

function replacer(_key: string, value: unknown): unknown {
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  return value;
}

/** Replaces each field that cannot be serialized (cycles, BigInt) with a placeholder. */
function safeFields(fields: LogFields): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    try {
      JSON.stringify(value, replacer);
      safe[key] = value;
    } catch {
      safe[key] = UNSERIALIZABLE;
    }
  }
  return safe;
}

/** Serializes an entry as one JSON object followed by `\n`. Core keys win over field keys. */
export function formatLogLine(entry: LogEntry): string {
  const record = {
    ...safeFields(entry.fields),
    time: entry.time.toISOString(),
    level: entry.level,
    msg: entry.msg,
  };
  return `${JSON.stringify(record, replacer)}\n`;
}
