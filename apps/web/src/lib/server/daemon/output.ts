/** A stream the daemon writes text lines to. */
export interface TextSink {
  write(chunk: string): unknown;
}

/** One line per message, the way `console.log`/`console.error` print a single string. */
export function lineWriter(sink: TextSink): (message: string) => void {
  return (message) => {
    sink.write(`${message}\n`);
  };
}

/** The daemon's standard output and error streams. */
export const processOutput = {
  out: lineWriter(process.stdout),
  err: lineWriter(process.stderr),
};
