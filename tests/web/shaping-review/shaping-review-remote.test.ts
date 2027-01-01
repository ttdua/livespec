import { expect, setDefaultTimeout, test } from "bun:test";
import { launchServer, remoteUrl } from "../../support/web-binary.ts";
import { storedQuestion } from "../support/dev-app.ts";
import { jsonRecord } from "../support/helpers.ts";

// timeout: starting the built server takes seconds on a loaded machine.
setDefaultTimeout(60_000);

const REMOTE = "src/lib/features/shaping-review/remote/shaping-review.remote.ts";
const REQUESTS = "src/lib/features/requests/remote/requests.remote.ts";

/** Both queries with their arguments as devalue: an object holds the indexes of its values. */
const calls = (id: string) =>
  [
    ["getShapingReview", [id]],
    ["previewNames", [{ requestId: 1, edits: 2 }, id, []]],
  ] as const;

test("Request of another kind: an unknown id is 404 and a malformed one 400", async () => {
  const server = await launchServer();
  try {
    for (const [id, status] of [
      ["request_nope", 404],
      ["not an id", 400],
    ] as const) {
      for (const [name, devalue] of calls(id)) {
        const url = remoteUrl(server.base, REMOTE, name, [...devalue]);
        expect(await jsonRecord(await fetch(url)), `${name} ${id}`).toMatchObject({
          type: "error",
          error: { status },
        });
      }
    }
  } finally {
    await server.dispose();
  }
});

test("Request of another kind: the id of a stored question is 404", async () => {
  const question = await storedQuestion();
  try {
    const server = await launchServer({ LIVESPEC_DATA_DIR: question.dir });
    try {
      const stored = remoteUrl(server.base, REQUESTS, "getRequest", [question.id]);
      expect(await jsonRecord(await fetch(stored))).toMatchObject({ type: "result" });
      for (const [name, devalue] of calls(question.id)) {
        const url = remoteUrl(server.base, REMOTE, name, [...devalue]);
        expect(await jsonRecord(await fetch(url)), name).toMatchObject({
          type: "error",
          error: { status: 404 },
        });
      }
    } finally {
      await server.dispose();
    }
  } finally {
    await question.dispose();
  }
});
