import { tick } from "svelte";
import { createMutationCover } from "../domain/mutation-cover.ts";

/** The mutations of the open chats: their responses refresh the page, so live versions skip a read. */
export const chatMutations = createMutationCover((release) => void tick().then(release));
