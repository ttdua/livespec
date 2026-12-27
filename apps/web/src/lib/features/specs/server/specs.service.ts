import type { DocId, ProjectId } from "@livespec/contracts";
import type { DocItem } from "@livespec/durable-docs";
import type { ItemView } from "#lib/features/dialogs/domain.ts";
import {
  badgesFor,
  buildSpecsView,
  docKindOf,
  specsVersion,
  type SpecItemBody,
  type SpecKind,
  type SpecsView,
} from "../domain.ts";
import type { ChangeNames, SpecsDocs } from "./ports.ts";
import { digestOf } from "#lib/server/digest.ts";
import { assembleItem, historyIds } from "./spec-item.ts";

export interface SpecsService {
  view(p: ProjectId): Promise<SpecsView>;
  version(p: ProjectId): Promise<string>;
  /** `null` when the doc is not a living item of the project or is of another kind. */
  item(kind: SpecKind, p: ProjectId, docId: DocId): Promise<ItemView<SpecItemBody> | null>;
}

export type SpecsServiceDeps = Readonly<{ docs: SpecsDocs; names: ChangeNames }>;

async function readAll(deps: SpecsServiceDeps, p: ProjectId) {
  const [living, locks, open, names] = await Promise.all([
    deps.docs.living(p),
    deps.docs.locks(p),
    deps.docs.openDeltas(p),
    deps.names.names(p),
  ]);
  return { living, locks, open, names };
}

export function createSpecsService(deps: SpecsServiceDeps): SpecsService {
  return {
    async view(p) {
      const read = await readAll(deps, p);
      const version = digestOf(specsVersion(read.living, read.locks, read.open));
      return buildSpecsView(p, read.living, badgesFor(read), version);
    },
    async version(p) {
      const [living, locks, open] = await Promise.all([
        deps.docs.living(p),
        deps.docs.locks(p),
        deps.docs.openDeltas(p),
      ]);
      return digestOf(specsVersion(living, locks, open));
    },
    async item(kind, p, docId) {
      const read = await readAll(deps, p);
      const item: DocItem | undefined = read.living.find((i) => i.id === docId);
      if (item === undefined || item.kind !== docKindOf[kind]) return null;
      const versions = await deps.docs.histories(p, historyIds(item, read.living));
      const ctx = { projectId: p, living: read.living, badges: badgesFor(read), names: read.names };
      return assembleItem(ctx, item, versions);
    },
  };
}
