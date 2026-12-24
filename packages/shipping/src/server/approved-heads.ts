import { domainError, err, type ChangeId, type RequestId } from "@livespec/contracts";
import type { ShippingDeps } from "./deps.ts";

/** A read of the head of a change branch. */
export type Head = Awaited<ReturnType<ShippingDeps["repo"]["head"]>>;

/**
 * The branch head at the first sight of each approval. Every attempt to publish a request gets the
 * answer of the first read that was started for it, also when that read failed.
 */
export type ApprovedHeads = {
  /** Reads the head of `changeId` when `requestId` is asked for the first time. Never rejects. */
  of(changeId: ChangeId, requestId: RequestId): Promise<Head>;
  /** The changes that have an approval whose head is kept now. */
  changes(): readonly ChangeId[];
  /** The approvals of the change whose head is kept now. */
  held(changeId: ChangeId): readonly RequestId[];
  /** Drops the head of an approval that no later attempt reads. */
  forget(changeId: ChangeId, requestId: RequestId): void;
};

async function readHead(
  { repo, logger }: Pick<ShippingDeps, "repo" | "logger">,
  changeId: ChangeId,
): Promise<Head> {
  try {
    return await repo.head(changeId);
  } catch (error) {
    const kind = error instanceof Error ? error.name : typeof error;
    logger.error("reading the approved head failed", { changeId, error: kind });
    return err(domainError("head-unreadable", "the head of the change branch could not be read"));
  }
}

export function createApprovedHeads(deps: Pick<ShippingDeps, "repo" | "logger">): ApprovedHeads {
  const heads = new Map<ChangeId, Map<RequestId, Promise<Head>>>();
  return {
    of(changeId, requestId) {
      const ofChange = heads.get(changeId) ?? new Map<RequestId, Promise<Head>>();
      const known = ofChange.get(requestId);
      if (known !== undefined) return known;
      const read = readHead(deps, changeId);
      heads.set(changeId, ofChange.set(requestId, read));
      return read;
    },
    changes: () => [...heads.keys()],
    held: (changeId) => [...(heads.get(changeId)?.keys() ?? [])],
    forget(changeId, requestId) {
      const ofChange = heads.get(changeId);
      ofChange?.delete(requestId);
      if (ofChange?.size === 0) heads.delete(changeId);
    },
  };
}
