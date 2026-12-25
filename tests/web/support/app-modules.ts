import { changesMigrations } from "@livespec/changes";
import { decidersMigrations } from "@livespec/decider-system-one/server";
import { docsMigrations } from "@livespec/durable-docs";
import { forgeMigrations } from "@livespec/forge";
import { forgeItemsMigrations } from "@livespec/forge-items";
import { inputsMigrations } from "@livespec/inputs";
import { mcpLibraryMigrations } from "@livespec/mcp-library/server";
import { mcpMigrations } from "@livespec/mcp/server";
import { poolsMigrations } from "@livespec/model-pools/server";
import { packsMigrations } from "@livespec/packs";
import { projectsMigrations } from "@livespec/projects";
import { referencesMigrations } from "@livespec/references/server";
import { requestsMigrations } from "@livespec/requests";
import { reviewsMigrations } from "@livespec/reviews";
import { scoutsMigrations } from "@livespec/scouts";
import { fixLoopMigrations } from "@livespec/fix-loop";
import { unitsMigrations } from "@livespec/units";
import { shippingMigrations } from "@livespec/shipping";
import { shapingsMigrations } from "@livespec/shapings";
import { skillsMigrations } from "@livespec/skills/server";
import { usageMigrations } from "@livespec/usage";
import { dialogsMigrations } from "../../../apps/web/src/lib/features/dialogs/server/drafts.store.ts";

/** Every store migration module the wired app needs, for tests that build `wireApp` over a test store. */
export const MODULES = [
  forgeMigrations,
  projectsMigrations,
  docsMigrations,
  referencesMigrations,
  forgeItemsMigrations,
  mcpMigrations,
  inputsMigrations,
  poolsMigrations,
  decidersMigrations,
  usageMigrations,
  skillsMigrations,
  packsMigrations,
  mcpLibraryMigrations,
  dialogsMigrations,
  changesMigrations,
  shapingsMigrations,
  requestsMigrations,
  unitsMigrations,
  reviewsMigrations,
  scoutsMigrations,
  fixLoopMigrations,
  shippingMigrations,
];
