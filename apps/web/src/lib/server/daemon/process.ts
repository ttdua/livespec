import { isRecord } from "@livespec/contracts";
import { HEALTH_PATH } from "./guard";

const PROBE_TIMEOUT_MS = 1000;

/** True when a process with `pid` exists (signal 0 probe). */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return isRecord(error) && error.code === "EPERM";
  }
}

/** True when a livespec daemon answers the health endpoint on `port`. */
export async function probe(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}${HEALTH_PATH}`, {
      headers: { host: `127.0.0.1:${port}` },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return response.status === 200 && (await response.text()) === "ok";
  } catch {
    return false;
  }
}
