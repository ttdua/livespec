import type { RemoteCall } from "@livespec/telemetry";

/**
 * Remote functions are served at `<base>/<app_dir>/remote/<hash>/<name>[/<args>]`. This app fixes
 * `base` to "" and `app_dir` to `_app`, so the prefix below is a constant.
 */
const PREFIX = "/_app/remote/";

/**
 * Identifies the remote function a request path calls, from its first two segments only: the
 * arguments and the query string are never read. An unknown hash or a malformed path gives `undefined`.
 */
export function parseRemoteCall(
  pathname: string,
  files: Readonly<Record<string, string>>,
): RemoteCall | undefined {
  if (!pathname.startsWith(PREFIX)) return undefined;
  const [hash, name] = pathname.slice(PREFIX.length).split("/");
  if (hash === undefined || name === undefined || name === "") return undefined;
  const file = Object.hasOwn(files, hash) ? files[hash] : undefined;
  return file === undefined ? undefined : { file, name };
}
