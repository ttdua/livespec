/** A query as a component finds it when it is mounted. */
export type FirstLoad = Readonly<{
  /** It already holds data. */
  ready: boolean;
  /** Its last read failed. */
  failed: boolean;
  /** An earlier mount requested its first data and the answer has not arrived. */
  inFlight: boolean;
  /** The item version that request started at, when its mount gave one. */
  startedAt?: string | undefined;
}>;

/** The request starts with this mount, so its answer is at least as new as what the mount knows. */
const startsNow = ({ ready, failed, inFlight }: FirstLoad): boolean =>
  !ready && !failed && !inFlight;

/**
 * The version data without one of its own is read at, given the item's; `undefined` when unknown.
 * A mount that joins a request still in flight gets the version that request started at.
 */
export const firstLoadVersion = (load: FirstLoad, itemVersion: string): string | undefined => {
  if (startsNow(load)) return itemVersion;
  return load.inFlight && !load.ready ? load.startedAt : undefined;
};

/** Whether the first load of a row's detail is also its last read; `final` as known at the mount. */
export const isLastRead = (load: FirstLoad, final: boolean): boolean => final && startsNow(load);

export interface RequestsInFlight {
  has(key: string): boolean;
  /** The version given for the request of `key` that is in flight. */
  startedAt(key: string): string | undefined;
  /** Knows `key` until `request` is answered or fails; resolves then, never rejects. */
  track(key: string, request: PromiseLike<unknown>, version?: string): Promise<void>;
}

export function createRequestsInFlight(): RequestsInFlight {
  const keys = new Map<string, string | undefined>();
  return {
    has: (key) => keys.has(key),
    startedAt: (key) => keys.get(key),
    async track(key, request, version) {
      keys.set(key, version);
      await Promise.resolve(request).catch(() => undefined);
      keys.delete(key);
    },
  };
}
