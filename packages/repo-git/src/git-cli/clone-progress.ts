import type { CloneProgress } from "@livespec/contracts";

const LINE =
  /^(?:remote: )?(Counting|Compressing|Receiving|Resolving) (?:objects|deltas):\s+(\d{1,3})%/;
const PHASES: Readonly<Record<string, CloneProgress["phase"]>> = {
  Counting: "counting",
  Compressing: "counting",
  Receiving: "receiving",
  Resolving: "resolving",
};

/** Feeds raw `git clone --progress` stderr in; reports parsed progress out. */
export function createProgressParser(onProgress: (p: CloneProgress) => void): {
  push(chunk: string): void;
  /** Parses an unterminated final fragment; call when the stream ended. */
  end(): void;
} {
  let pending = "";
  const highest = new Map<CloneProgress["phase"], number>();
  let last: CloneProgress | undefined;

  function line(text: string): void {
    const match = LINE.exec(text);
    if (match === null) return;
    const phase = PHASES[match[1] as string];
    const percent = Number(match[2]);
    if (phase === undefined || percent > 100) return;
    if (percent < (highest.get(phase) ?? 0)) return;
    highest.set(phase, percent);
    if (last?.phase === phase && last.percent === percent) return;
    last = { phase, percent };
    onProgress(last);
  }

  return {
    push(chunk) {
      const parts = (pending + chunk).split(/\r\n|\r|\n/);
      pending = parts.pop() ?? "";
      for (const part of parts) line(part);
    },
    end() {
      const rest = pending;
      pending = "";
      line(rest);
    },
  };
}
