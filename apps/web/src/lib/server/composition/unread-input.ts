import { TRANSFERABLE_STATES, type Input } from "@livespec/inputs";

/** Whether the session has not read the Input yet, so it still moves to the session's successor. */
export const isUnread = (input: Input): boolean => TRANSFERABLE_STATES.includes(input.state);
