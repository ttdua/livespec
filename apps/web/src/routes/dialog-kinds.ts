import { chatKind } from "#lib/features/chat/kinds.ts";
import "#lib/features/chat/actions.ts";
import { registerDialogKinds } from "#lib/features/dialogs/index.ts";
import { specKinds } from "#lib/features/specs/index.ts";
import { timelineKinds } from "#lib/features/timelines/index.ts";
import { devExtensions } from "#dev-extensions";

/**
 * Registers every dialog kind of the app; runs on server and client, awaited once by the root
 * layout. Development kinds come from `#dev-extensions` (empty in a build).
 */
export async function registerAppDialogKinds(): Promise<void> {
  registerDialogKinds([...specKinds, chatKind, ...timelineKinds, ...devExtensions.dialogKinds]);
}
