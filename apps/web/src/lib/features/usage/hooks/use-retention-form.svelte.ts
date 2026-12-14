import { getUsageSettings, updateRetention } from "../remote/usage-settings.remote.ts";

export interface RetentionForm {
  readonly settings: ReturnType<typeof getUsageSettings>;
  readonly fields: typeof updateRetention.fields;
  readonly form: ReturnType<typeof updateRetention.enhance>;
}

/** The hidden `expectedVersion` follows the settings query, which the form sets after success. */
export function useRetentionForm(): RetentionForm {
  return {
    get settings() {
      return getUsageSettings();
    },
    fields: updateRetention.fields,
    get form() {
      return updateRetention.enhance(async (form) => {
        await form.submit();
      });
    },
  };
}
