import { tick } from "svelte";
import { createMutationCover } from "#lib/shared/domain/mutation-cover.ts";

/**
 * The commands of the open dialogs, keyed `"stack"`: their responses bring the new data, so live
 * reloads and the "Content changed" banner wait for the release and compare versions then.
 */
export const dialogMutations = createMutationCover<void>((release) => void tick().then(release));
