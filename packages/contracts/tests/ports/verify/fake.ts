import type { VerifyOutcome, VerifyPort, VerifyRequest } from "../../../src/ports/verify/port.ts";
import { redactAndTail } from "../../../src/ports/verify/port.ts";

export type ScriptedCommand = {
  exitCode?: number;
  signal?: string;
  output?: string;
  durationMs: number;
  notFound?: boolean;
};

/** Deterministic `VerifyPort`: commands and directories are declared up front; nothing sleeps. */
export class ScriptedVerify implements VerifyPort {
  readonly #directories = new Set<string>();
  readonly #commands = new Map<string, ScriptedCommand>();

  addDirectory(dir: string): void {
    this.#directories.add(dir);
  }

  define(command: string, script: ScriptedCommand): void {
    this.#commands.set(command, { ...script });
  }

  async run(req: VerifyRequest): Promise<VerifyOutcome> {
    if (!this.#directories.has(req.cwd)) return cannotRun("no-directory", 0);
    await Promise.resolve();
    if (req.signal?.aborted === true) return cannotRun("cancelled", 0);
    const script = this.#commands.get(req.command);
    if (script === undefined || script.notFound === true) return cannotRun("not-found", 0);
    if (script.durationMs > req.timeoutMs) return cannotRun("timeout", req.timeoutMs);
    const outputTail = redactAndTail(script.output ?? "", req.secrets);
    const durationMs = script.durationMs;
    emitOutput(req, outputTail);
    if (script.signal !== undefined) {
      return { kind: "red", exitCode: null, signal: script.signal, durationMs, outputTail };
    }
    const exitCode = script.exitCode ?? 0;
    if (exitCode === 0) return { kind: "green", exitCode: 0, durationMs, outputTail };
    return { kind: "red", exitCode, signal: null, durationMs, outputTail };
  }
}

function emitOutput(req: VerifyRequest, outputTail: string): void {
  try {
    req.onOutput?.(outputTail);
  } catch {
    // A failing progress observer must not change the outcome.
  }
}

function cannotRun(
  reason: Extract<VerifyOutcome, { kind: "cannot-run" }>["reason"],
  durationMs: number,
): VerifyOutcome {
  return { kind: "cannot-run", reason, durationMs, outputTail: "" };
}
