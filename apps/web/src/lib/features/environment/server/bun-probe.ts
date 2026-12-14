import type { EnvironmentProbe } from "./probe.ts";

/** Runs `git --version`; `null` on a spawn error or a non-zero exit. */
export const bunEnvironmentProbe: EnvironmentProbe = {
  async gitVersion() {
    try {
      const proc = Bun.spawn(["git", "--version"], { stdout: "pipe", stderr: "ignore" });
      const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
      return code === 0 ? out.trim() : null;
    } catch {
      return null;
    }
  },
};
