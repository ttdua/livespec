import { describe, expect, test } from "bun:test";
import { connectionServes } from "../../../apps/web/src/lib/features/projects/server/connection-serves.ts";

const repo = { forge: "github", host: "github.com", owner: "acme", name: "api" } as const;

describe("connectionServes", () => {
  test("a connection on the repository's forge and host serves it", () => {
    expect(connectionServes(repo, { forge: "github", host: "github.com" })).toBe(true);
  });

  test("a connection on another host does not serve it", () => {
    expect(connectionServes(repo, { forge: "github", host: "ghe.example" })).toBe(false);
  });

  test("a connection of another forge kind does not serve it", () => {
    expect(connectionServes(repo, { forge: "gitea", host: "github.com" })).toBe(false);
  });
});
