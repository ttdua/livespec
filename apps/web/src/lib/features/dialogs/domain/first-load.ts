/** A query as a component finds it when it is mounted. */
export type FirstLoad = Readonly<{
  /** It already holds data. */
  ready: boolean;
  /** Its last read failed. */
  failed: boolean;
  /** An earlier mount requested its first data and the answer has not arrived. */
  inFlight: boolean;
}>;

/** The request starts with this mount, so its answer is at least as new as what the mount knows. */
const startsNow = ({ ready, failed, inFlight }: FirstLoad): boolean =>
  !ready && !failed && !inFlight;

/** The version data without one of its own is read at, given the item's; `undefined` when unknown. */
export const firstLoadVersion = (load: FirstLoad, itemVersion: string): string | undefined =>
  startsNow(load) ? itemVersion : undefined;

/** Whether the first load of a row's detail is also its last read; `final` as known at the mount. */
export const isLastRead = (load: FirstLoad, final: boolean): boolean => final && startsNow(load);

export interface RequestsInFlight {
  has(key: string): boolean;
  /** Knows `key` until `request` is answered or fails; resolves then, never rejects. */
  track(key: string, request: PromiseLike<unknown>): Promise<void>;
}

export function createRequestsInFlight(): RequestsInFlight {
  const keys = new Set<string>();
  return {
    has: (key) => keys.has(key),
    async track(key, request) {
      keys.add(key);
      await Promise.resolve(request).catch(() => undefined);
      keys.delete(key);
    },
  };
}
