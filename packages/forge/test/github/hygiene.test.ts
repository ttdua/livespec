import { expect, test } from "bun:test";
import { githubHygiene } from "./hygiene.ts";

test("keeps only the sandbox repo in /user/repos and redacts emails", () => {
  const body = [
    { full_name: "acme/app", owner: { email: "a@b.c" } },
    { full_name: "other/secret" },
  ];
  const out = githubHygiene("acme/app")({
    request: { method: "GET", path: "/user/repos?per_page=100" },
    response: { status: 200, headers: {}, body },
  });
  expect(out.response.body).toEqual([
    { full_name: "acme/app", owner: { email: "redacted@example.invalid" } },
  ]);
});
