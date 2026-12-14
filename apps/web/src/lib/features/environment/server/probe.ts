/** Reads facts about the machine the app runs on; it never starts an agent. */
export interface EnvironmentProbe {
  /** The output of `git --version`, or `null` when git cannot be run. */
  gitVersion(): Promise<string | null>;
}
