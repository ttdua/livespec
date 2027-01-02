import { expect, setDefaultTimeout, test } from "bun:test";
import { launchServer, remoteUrl } from "../../support/web-binary.ts";
import { storedQuestion } from "../support/dev-app.ts";
import { jsonRecord } from "../support/helpers.ts";

// timeout: starting the built server takes seconds on a loaded machine.
setDefaultTimeout(60_000);

const REMOTE = "src/lib/features/plan-gate/remote/plan-gate.remote.ts";

test("Request of another kind: an unknown id and a question are 404, a malformed id 400", async () => {
  const question = await storedQuestion();
  try {
    const server = await launchServer({ LIVESPEC_DATA_DIR: question.dir });
    try {
      for (const [id, status] of [
        ["request_nope", 404],
        [question.id, 404],
        ["not an id", 400],
      ] as const) {
        const url = remoteUrl(server.base, REMOTE, "getPlanGate", [id]);
        expect(await jsonRecord(await fetch(url)), id).toMatchObject({
          type: "error",
          error: { status },
        });
      }
    } finally {
      await server.dispose();
    }
  } finally {
    await question.dispose();
  }
});
