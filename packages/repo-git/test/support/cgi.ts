export type CgiConfig = {
  readonly projectRoot: string;
  readonly user: string;
  /** Git config isolation (e.g. from `isolatedGitEnv`). */
  readonly gitEnv: Record<string, string>;
};

const HEADER_END = /\r?\n\r?\n/;

/** Run `git http-backend` for one request and translate its CGI output. */
export async function runHttpBackend(req: Request, cfg: CgiConfig): Promise<Response> {
  const url = new URL(req.url);
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "",
    ...cfg.gitEnv,
    GIT_PROJECT_ROOT: cfg.projectRoot,
    GIT_HTTP_EXPORT_ALL: "1",
    REMOTE_USER: cfg.user,
    PATH_INFO: url.pathname,
    QUERY_STRING: url.search.slice(1),
    REQUEST_METHOD: req.method,
    CONTENT_TYPE: req.headers.get("content-type") ?? "",
  };
  const encoding = req.headers.get("content-encoding");
  if (encoding !== null) env.HTTP_CONTENT_ENCODING = encoding;
  const protocol = req.headers.get("git-protocol");
  if (protocol !== null) env.HTTP_GIT_PROTOCOL = protocol;
  const length = req.headers.get("content-length");
  if (length !== null) env.CONTENT_LENGTH = length;

  let proc: ReturnType<typeof Bun.spawn>;
  try {
    proc = Bun.spawn(["git", "http-backend"], {
      env,
      stdin: req.body === null ? "ignore" : req,
      stdout: "pipe",
      stderr: "pipe",
    });
  } catch (cause) {
    throw new Error(`cannot run \`git http-backend\`; is git installed? ${String(cause)}`);
  }
  const [outBytes, stderr] = await Promise.all([
    new Response(proc.stdout as ReadableStream).arrayBuffer(),
    new Response(proc.stderr as ReadableStream).text(),
  ]);
  const out = Buffer.from(outBytes);
  const code = await proc.exited;
  const text = out.toString("latin1");
  const match = HEADER_END.exec(text);
  if (match === null) {
    throw new Error(`git http-backend produced no CGI headers (exit ${code}): ${stderr}`);
  }
  const headers = new Headers();
  let status = 200;
  for (const line of text.slice(0, match.index).split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const name = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (name.toLowerCase() === "status") status = Number.parseInt(value, 10);
    else headers.append(name, value);
  }
  return new Response(out.subarray(match.index + match[0].length), { status, headers });
}
