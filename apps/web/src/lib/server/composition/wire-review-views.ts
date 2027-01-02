import { sqliteChangeRepositories } from "@livespec/changes";
import { singleton, type Registry } from "@livespec/di";
import { sqliteRepository as sqlitePacksRepository } from "@livespec/packs";
import { createDefineGate } from "#lib/features/define-gate/server/define-gate.service.ts";
import { createPlanGate } from "#lib/features/plan-gate/server/plan-gate.service.ts";
import { createShapingReview } from "#lib/features/shaping-review/server/shaping-review.service.ts";
import {
  changeDocumentReference,
  specDeltaReference,
  unitPlanReference,
} from "./change-agent/draft-references.ts";
import { packFlowsOf } from "./changes-adapters.ts";
import {
  ChangesToken,
  DefineGateToken,
  DurableDocsToken,
  PacksToken,
  PlanGateToken,
  RequestsToken,
  ShapingReviewToken,
  ShapingsToken,
  StoreToken,
  UnitsToken,
} from "./tokens.ts";
import { changeFactsOf } from "./units-adapters.ts";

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
      PlanGateToken,
      singleton((r) => {
        const store = r.resolve(StoreToken);
        const flows = packFlowsOf(r.resolve(PacksToken), sqlitePacksRepository(store));
        const facts = changeFactsOf(sqliteChangeRepositories(store), flows);
        return createPlanGate({
          requests: r.resolve(RequestsToken),
          units: r.resolve(UnitsToken),
          phaseOf: (changeId) => facts.get(changeId),
          docs: r.resolve(DurableDocsToken),
          planId: (changeId) => unitPlanReference(changeId, 0).id,
        });
      }),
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
