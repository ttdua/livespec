import { formatDialogRef, type DialogRef } from "#lib/features/dialogs/domain.ts";

/** Deep link the shell opens as a dialog; without an origin the link is relative. */
export function notificationLink(
  origin: string | undefined,
  projectId: string,
  ref: DialogRef,
): string {
  const dialog = formatDialogRef({ kind: ref.kind, id: encodeURIComponent(ref.id) });
  return `${origin ?? ""}/projects/${encodeURIComponent(projectId)}?d=${dialog}`;
}
