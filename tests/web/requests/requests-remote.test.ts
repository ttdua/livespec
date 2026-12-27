import { expect, setDefaultTimeout, test } from "bun:test";
import { launchServer, remoteUrl } from "../../support/web-binary.ts";
import { jsonRecord } from "../support/helpers.ts";

// timeout: starting the built server takes seconds on a loaded machine.
setDefaultTimeout(60_000);

const REQUESTS = "src/lib/features/requests/remote/requests.remote.ts";

/** Posts the fields of a `form` to the built server, as `saveAppConfig` is posted. */
async function post(base: string, name: string, fields: Record<string, string>) {
  const url = remoteUrl(base, REQUESTS, name);
  const formId = url.pathname.replace("/_app/remote/", "");
  const body = new FormData();
  for (const [field, value] of Object.entries(fields)) body.set(`${field}/${formId}`, value);
  return jsonRecord(
    await fetch(url, { method: "POST", headers: { origin: new URL(base).origin }, body }),
  );
}

const answer = { choice: "option:a", contentVersion: "v" };
const message = { text: "why?" };

test("Unknown request is refused", async () => {
  const server = await launchServer();
  try {
    for (const [name, fields] of [
      ["answerRequest", answer],
      ["sendDiscussion", message],
    ] as const) {
      const unknown = await post(server.base, name, { ...fields, id: "request_nope" });
      expect(unknown, name).toMatchObject({ type: "error", error: { status: 404 } });
      const malformed = await post(server.base, name, { ...fields, id: "not an id" });
      expect(malformed, name).toMatchObject({ type: "result" });
      expect(String(malformed.data), name).toContain("Malformed request id");
    }
  } finally {
    await server.dispose();
  }
});
