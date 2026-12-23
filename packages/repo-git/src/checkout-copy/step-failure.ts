import { errnoCode } from "../git-cli/fs-errors.ts";

/** A failed command of a copy step; its message is a cause that is safe to show. */
export class CommandFailed extends Error {
  override readonly name = "CommandFailed";
}

/** A command that ended without success, by its exit status or its timeout. */
export function commandFailed(exitCode: number | null | undefined, timedOut?: boolean) {
  if (timedOut === true) return new CommandFailed("timed out");
  return new CommandFailed(typeof exitCode === "number" ? `exit code ${exitCode}` : "");
}

/** `<step> failed`, with the errno code, exit code or timeout behind `error` when it has one. */
export function stepFailureMessage(step: string, error: unknown): string {
  const cause = error instanceof CommandFailed ? error.message : errnoCode(error);
  return cause === undefined || cause === "" ? `${step} failed` : `${step} failed (${cause})`;
}
