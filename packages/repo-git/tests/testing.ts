import { bunCommandRunner, type CommandRunner } from "../src/git-cli/runner.ts";

export function recordingCommandRunner(inner: CommandRunner = bunCommandRunner): CommandRunner & {
  readonly calls: { args: readonly string[]; env: Readonly<Record<string, string>> }[];
} {
  const calls: { args: readonly string[]; env: Readonly<Record<string, string>> }[] = [];
  const runner: CommandRunner = (args, opts) => {
    calls.push({ args, env: opts.env });
    return inner(args, opts);
  };
  return Object.assign(runner, { calls });
}
export { RecordingDependencyLinker } from "../src/verify/dependency-links.ts";
export { configHooksSkipReason } from "./support/config-hooks.ts";
