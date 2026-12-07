import { appendFileSync, chmodSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Clock, LogFields, Logger, LogLevel } from "@livespec/contracts";
import { formatLogLine } from "./format.ts";
import { logFileName, rotateLogFiles } from "./rotation.ts";

/** Options for the local file logger. */
export interface FileLoggerOptions {
  dir: string;
  level: LogLevel;
  clock: Clock;
  /** Size limit of `livespec.log` before rotation. Default 10 MiB. */
  maxBytes?: number;
  /** Number of rotated files kept. Default 5. */
  maxFiles?: number;
  onError?: (error: unknown) => void;
}

/** Logger that writes JSON lines to `<dir>/livespec.log`. */
export interface FileLogger extends Logger {
  close(): void;
}

const RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };
export const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_FILES = 5;
const FILE_MODE = 0o600;

/** Shared mutable state behind a logger and its children. */
interface Sink {
  closed: boolean;
  size: number;
}

export function createFileLogger(options: FileLoggerOptions): FileLogger {
  const { dir, clock, onError } = options;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  if (!(maxBytes >= 1)) throw new RangeError(`maxBytes must be >= 1, got ${maxBytes}`);
  if (!(maxFiles >= 1)) throw new RangeError(`maxFiles must be >= 1, got ${maxFiles}`);
  const path = join(dir, logFileName());

  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  appendFileSync(path, "", { mode: FILE_MODE });
  chmodSync(path, FILE_MODE);

  const sink: Sink = { closed: false, size: statSync(path).size };
  const minRank = RANK[options.level];

  /** A throwing reporter must not escape into the caller either. */
  function reportError(error: unknown): void {
    try {
      onError?.(error);
    } catch {
      // Reporter failed; logging stays silent by contract.
    }
  }

  function write(level: LogLevel, msg: string, context: LogFields, fields?: LogFields): void {
    if (sink.closed || RANK[level] < minRank) return;
    try {
      const line = formatLogLine({
        time: clock.now(),
        level,
        msg,
        fields: { ...context, ...fields },
      });
      const bytes = Buffer.byteLength(line);
      if (sink.size > 0 && sink.size + bytes > maxBytes) {
        rotateLogFiles(dir, maxFiles);
        sink.size = 0;
      }
      appendFileSync(path, line, { mode: FILE_MODE });
      sink.size += bytes;
    } catch (error) {
      reportError(error);
    }
  }

  function makeLogger(context: LogFields): FileLogger {
    return {
      debug: (msg, fields) => write("debug", msg, context, fields),
      info: (msg, fields) => write("info", msg, context, fields),
      warn: (msg, fields) => write("warn", msg, context, fields),
      error: (msg, fields) => write("error", msg, context, fields),
      child: (fields) => makeLogger({ ...context, ...fields }),
      close: () => {
        sink.closed = true;
      },
    };
  }

  return makeLogger({});
}
