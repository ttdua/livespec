/** Parses `LIVESPEC_PORT`: unset or empty selects an OS-assigned port (`0`). */
export function parsePort(value: string | undefined): number {
  if (value === undefined || value === "") return 0;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port > 65535) {
    throw new Error(`Invalid LIVESPEC_PORT: ${JSON.stringify(value)}`);
  }
  return port;
}
