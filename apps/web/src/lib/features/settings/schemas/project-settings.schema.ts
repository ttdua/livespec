import { PHASE_KINDS, SESSION_ROLES } from "@livespec/contracts";
import * as v from "valibot";
import { shownVersion } from "./fields.ts";
import { projectIdSchema } from "./project-id.schema.ts";

/** An empty selection means no limit: `null`, never `[]` (the services refuse an empty list). */
const limit = <const T extends readonly [string, ...string[]]>(values: T) =>
  v.pipe(
    v.optional(v.array(v.picklist(values)), []),
    v.transform((selected): T[number][] | null => (selected.length === 0 ? null : selected)),
  );
const roles = limit(SESSION_ROLES);
const phaseKinds = limit(PHASE_KINDS);

const name = v.pipe(v.string(), v.minLength(1), v.maxLength(200));

export const skillSettingFormSchema = v.object({
  projectId: projectIdSchema,
  name,
  enabled: v.optional(v.boolean(), false),
  roles,
  phaseKinds,
});

export const optInFormSchema = v.object({
  projectId: projectIdSchema,
  name,
  on: v.optional(v.boolean(), false),
  roles,
  phaseKinds,
});

/** Role `all` is every role: `null`. */
export const denialFormSchema = v.object({
  projectId: projectIdSchema,
  agentId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  kind: v.picklist(["server", "tool"]),
  name,
  role: v.pipe(
    v.picklist(["all", ...SESSION_ROLES]),
    v.transform((role) => (role === "all" ? null : role)),
  ),
  action: v.picklist(["deny", "allow"]),
});

export const packSwitchFormSchema = v.object({
  projectId: projectIdSchema,
  expectedVersion: shownVersion,
  packId: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
});

export const initSpecsFormSchema = v.object({ projectId: projectIdSchema });

export const deleteProjectFormSchema = v.object({ projectId: projectIdSchema });
