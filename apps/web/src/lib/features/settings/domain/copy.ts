/** Fixed UI copy of the settings pages (spec `ui-settings-library`), verbatim. */
export const PACK_LOCKED = "The pack cannot change while work is in progress.";
export const ALREADY_UP_TO_DATE = "Already up to date.";
export const STORED_TEXT_HINT =
  "Stored as plain text. Put secrets in variables and reference them as ${NAME}.";
export const DAEMON_VARIABLE_WARNING =
  "livespec uses this variable itself; its value would be passed to the server.";
export const FLAGGED_HINT = "Can write to the forge or push. Review before allowing.";
export const ALLOWED = "Allowed";
export const NOT_REPORTED = "Not reported yet";
export const ALL_ROLES = "All roles";
export const ALL_PHASES = "All phases";
export const SAVED_RESTART = "Saved. Restart livespec to apply.";
export const DSN_SET = "Set";
export const DSN_NOT_SET = "Not set";
export const CLEAR_DSN = "Clear DSN";

export const removeServerPrompt = (name: string): string =>
  `Remove ${name}? Projects that use it lose it.`;

export const PROJECT_HELD = "The project cannot be deleted while work is in progress.";

export const deleteProjectPrompt = (name: string, clonePath: string): string =>
  `Delete ${name}? The clone folder ${clonePath} stays on disk.`;

export const NOT_SET = "not set";
export const ALL_SCORES_BECOME_YOURS =
  "Changing one score makes you the source of all scores of this model.";
export const KEY_VARIABLE_HINT = "The name of the environment variable, not the key.";
export const REVIEWER_LABEL = "Prefer another model for reviews";
export const REVIEWER_HINT =
  "On: deciders are told to prefer another model than the implementer's, and the rules use one when it is available. Off: any model may review.";
export const RULES_FALLBACK = "rules — last fallback";
export const HEADERS_HINT = "Stored as plain text and shown here. Put the key in its own field.";
export const KEY_WAS_CLEARED = "The key was cleared. Set it again after saving.";

export const removeProviderPrompt = (id: string): string => `Remove ${id}? Its key is deleted.`;

export const originQuestion = (id: string, origin: string): string =>
  `The key of ${id} would be sent to ${origin}.`;
