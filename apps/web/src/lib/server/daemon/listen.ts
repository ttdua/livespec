import { isRecord } from "@livespec/contracts";
export const DEFAULT_PORT = 4317;

export interface ListenOptions<S> {
  port: number | undefined;
  serve: (port: number) => S;
}

export function listen<S>(options: ListenOptions<S>): S {
  const port = options.port ?? DEFAULT_PORT;
  try {
    return options.serve(port);
  } catch (error) {
    if (isAddressInUse(error)) {
      throw new Error(`Port ${port} is already in use`, { cause: error });
    }
    throw error;
  }
}

function isAddressInUse(error: unknown): boolean {
  return isRecord(error) && error.code === "EADDRINUSE";
}
