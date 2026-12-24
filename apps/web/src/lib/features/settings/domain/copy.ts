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
