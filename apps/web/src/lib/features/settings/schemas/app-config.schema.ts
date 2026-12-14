import * as v from "valibot";

/**
 * Types only: ranges come from `writeSettings`. Empty strings stay `""`; the service mapping
 * (design D9b) decides between keep, remove and omit. Secret field names start with `_`.
 */
export const appConfigFormSchema = v.object({
  _dsn: v.optional(v.string()),
  clearDsn: v.optional(v.boolean()),
  environment: v.optional(v.string()),
  tracesSampleRate: v.optional(v.number()),
  logs: v.optional(v.picklist(["true", "false"])),
  level: v.optional(v.string()),
});
export type AppConfigForm = v.InferOutput<typeof appConfigFormSchema>;
