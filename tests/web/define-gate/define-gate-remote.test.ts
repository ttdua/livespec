import { expect, setDefaultTimeout, test } from "bun:test";
import { launchServer, remoteUrl } from "../../support/web-binary.ts";
import { jsonRecord } from "../support/helpers.ts";

// timeout: starting the built server takes seconds on a loaded machine.
setDefaultTimeout(60_000);

const REMOTE = "src/lib/features/define-gate/remote/define-gate.remote.ts";

test("Request of another kind: an unknown id is 404 and a malformed one 400", async () => {
  const server = await launchServer();
  try {
    for (const [id, status] of [
      ["request_nope", 404],
      ["not an id", 400],
    ] as const) {
      const url = remoteUrl(server.base, REMOTE, "getDefineGate", [id]);
      expect(await jsonRecord(await fetch(url)), id).toMatchObject({
        type: "error",
        error: { status },
      });
    }
  } finally {
    await server.dispose();
  }
});
