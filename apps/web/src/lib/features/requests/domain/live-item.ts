import { itemVersion } from "#lib/features/dialogs/domain.ts";

type LiveVersions = Readonly<{
  version: () => string;
  latest: () => string | null | undefined;
}>;

/** The item a panel's chips follow: both versions without the part only panels show. */
export const liveItem = (
  version: () => string,
  latest: () => string | null | undefined,
): LiveVersions => ({
  version: () => itemVersion(version()),
  latest: () => itemVersion(latest()),
});
