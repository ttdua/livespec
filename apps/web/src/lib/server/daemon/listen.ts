export const PREFERRED_PORTS: readonly number[] = [
  4317, 4318, 4319, 4320, 4321, 4322, 4323, 4324, 4325, 4326,
];

export interface ListenOptions<S> {
  port: number | undefined;
  serve: (port: number) => S;
}

const OS_ASSIGNED_PORT = 0;

export function listen<S extends { port?: number | undefined }>(options: ListenOptions<S>): S {
  if (options.port !== undefined) {
    return listenRequested(options.port, options.serve);
  }
  return listenPreferred(options.serve);
}

function listenRequested<S>(port: number, serve: (port: number) => S): S {
  try {
    return serve(port);
  } catch (error) {
    if (isAddressInUse(error)) {
      throw new Error(`Port ${port} is already in use`, { cause: error });
    }
    throw error;
  }
}

function listenPreferred<S>(serve: (port: number) => S): S {
  const candidates = [...PREFERRED_PORTS, OS_ASSIGNED_PORT];
  for (let i = 0; ; i++) {
    try {
      return serve(candidates[i]!);
    } catch (error) {
      if (!isAddressInUse(error) || i === candidates.length - 1) {
        throw error;
      }
    }
  }
}

function isAddressInUse(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "EADDRINUSE";
}
