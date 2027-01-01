import { singleton, type Registry } from "@livespec/di";
import { createDefineGate } from "#lib/features/define-gate/server/define-gate.service.ts";
import { createShapingReview } from "#lib/features/shaping-review/server/shaping-review.service.ts";
import { changeDocumentReference, specDeltaReference } from "./change-agent/draft-references.ts";
import {
  ChangesToken,
  DefineGateToken,
  DurableDocsToken,
  RequestsToken,
  ShapingReviewToken,
  ShapingsToken,
} from "./tokens.ts";

/** Binds the content reads of the review views over the services of the app. */
export function bindReviewViews(registry: Registry): Registry {
  return registry
    .bind(
      DefineGateToken,
      singleton((r) =>
        createDefineGate({
          requests: r.resolve(RequestsToken),
          changes: r.resolve(ChangesToken),
          docs: r.resolve(DurableDocsToken),
          draftIds: (changeId) => [
            changeDocumentReference(changeId, 0).id,
            specDeltaReference(changeId, 0).id,
          ],
        }),
      ),
    )
    .bind(
      ShapingReviewToken,
      singleton((r) =>
        createShapingReview({
          requests: r.resolve(RequestsToken),
          shapings: r.resolve(ShapingsToken),
          changes: r.resolve(ChangesToken),
        }),
      ),
    );
}
