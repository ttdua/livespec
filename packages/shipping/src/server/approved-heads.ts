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
  /** Drops the head of an approval that the shipment of the change has stored. */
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
  const heads = new Map<string, Promise<Head>>();
  const keyOf = (changeId: ChangeId, requestId: RequestId) => `${changeId}/${requestId}`;
  return {
    of(changeId, requestId) {
      const key = keyOf(changeId, requestId);
      const known = heads.get(key);
      if (known !== undefined) return known;
      const read = readHead(deps, changeId);
      heads.set(key, read);
      return read;
    },
    forget: (changeId, requestId) => void heads.delete(keyOf(changeId, requestId)),
  };
}
