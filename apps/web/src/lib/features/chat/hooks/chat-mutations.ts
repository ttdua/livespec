import { tick } from "svelte";
import { createMutationCover } from "#lib/shared/domain/mutation-cover.ts";
import type { ChatVersions } from "../domain/views.ts";

/** The mutations of the open chats: their responses refresh the page, so their own versions skip a read. */
export const chatMutations = createMutationCover<ChatVersions>(
  (release) => void tick().then(release),
);
