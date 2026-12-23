import { expect, test } from "bun:test";
import { statusError } from "../../src/adapters/http.ts";

test("GitHub status mapping", () => {
  const none = new Headers();
  expect(statusError(200, none, "github")).toBeUndefined();
  expect(statusError(401, none, "github")).toBe("unauthorized");
  expect(statusError(429, none, "github")).toBe("rate-limited");
  expect(statusError(403, new Headers({ "X-RateLimit-Remaining": "0" }), "github")).toBe(
    "rate-limited",
  );
  expect(statusError(403, none, "github")).toBe("invalid");
  expect(statusError(502, none, "github")).toBe("unavailable");
  expect(statusError(404, none, "github")).toBe("invalid");
});

test("Gitea status mapping leaves non-401 answers below 500 to the prober", () => {
  const none = new Headers();
  expect(statusError(401, none, "gitea")).toBe("unauthorized");
  expect(statusError(500, none, "gitea")).toBe("unavailable");
  expect(statusError(403, none, "gitea")).toBeUndefined();
  expect(statusError(422, none, "gitea")).toBeUndefined();
});
