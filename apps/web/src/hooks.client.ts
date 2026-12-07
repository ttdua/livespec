import { browserHandleError, startBrowserTelemetry } from "@livespec/telemetry/client";
import type { ClientInit, HandleClientError } from "@sveltejs/kit/hooks";

/** Starts browser telemetry from the page settings; a no-op when the page has none. */
export const init: ClientInit = async () => {
  await startBrowserTelemetry(document);
};

export const handleError: HandleClientError = ({ error }) => {
  browserHandleError(error);
};
