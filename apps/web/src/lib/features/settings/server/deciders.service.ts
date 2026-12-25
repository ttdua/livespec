import { domainError, err, ok, type Result } from "@livespec/contracts";
import type { DeciderStrategy, EntryError } from "@livespec/decider-system-one";
import type { DeciderList, DeciderListing } from "@livespec/decider-system-one/server";
import { deciderIssues, type FormIssue } from "../domain/messages.ts";
import type { DeciderEntryForm } from "../schemas/decider.schema.ts";

type Done = Promise<Result<void, FormIssue[]>>;

const RENAME_MESSAGE = "Renaming a decider is not supported; remove it and add a new one.";

const saved = <T>(result: Result<T, EntryError>): Result<void, FormIssue[]> =>
  result.ok ? ok(undefined) : err(deciderIssues(result.error));

export function decidersView(list: Pick<DeciderList, "listDeciders">): Promise<DeciderListing> {
  return list.listDeciders();
}

/** Adds the entry, or edits it when `originalId` is given. */
export async function saveDecider(
  list: Pick<DeciderList, "addEntry" | "editEntry">,
  { originalId, id, ...fields }: DeciderEntryForm,
): Done {
  if (originalId === undefined) return saved(await list.addEntry({ id, ...fields }));
  if (originalId !== id) return err([{ path: ["id"], message: RENAME_MESSAGE }]);
  return saved(await list.editEntry(id, fields));
}

export async function removeDecider(
  list: Pick<DeciderList, "removeEntry">,
  { id }: { id: string },
): Done {
  return saved(await list.removeEntry(id));
}

export async function switchDecider(
  list: Pick<DeciderList, "setEnabled">,
  { id, enabled }: { id: string; enabled: boolean },
): Done {
  return saved(await list.setEnabled(id, enabled));
}

/** Swaps the entry with its neighbour in the stored order; at the edge it changes nothing. */
export async function moveDecider(
  list: Pick<DeciderList, "listDeciders" | "reorderEntries">,
  { id, direction }: { id: string; direction: "up" | "down" },
): Done {
  const ids = (await list.listDeciders()).entries.map((e) => e.id);
  const from = ids.indexOf(id);
  if (from === -1) return err(deciderIssues(domainError("not-found", "no such decider")));
  const to = direction === "up" ? from - 1 : from + 1;
  const neighbour = ids[to];
  if (neighbour === undefined) return ok(undefined);
  ids[to] = id;
  ids[from] = neighbour;
  return saved(await list.reorderEntries(ids));
}

export async function setStrategy(
  list: Pick<DeciderList, "setStrategy">,
  { strategy }: { strategy: DeciderStrategy },
): Done {
  await list.setStrategy(strategy);
  return ok(undefined);
}
