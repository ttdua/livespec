import { idOf } from "@livespec/contracts";
import { describe, expect, test } from "bun:test";
import { clonePathFor, createProject, projectHeld } from "../../src/domain/project.ts";
import { DEFAULT_PROJECT_SETTINGS, type NewProjectInput } from "../../src/domain/values.ts";

const input: NewProjectInput = {
  repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
  integrationBranch: "main",
  connection: "conn",
  orchestratorModel: { agentId: idOf("agent", "claude"), modelId: "opus" },
};
const ctx = { now: new Date(1000), eventId: idOf("event", "e1") };
const id = idOf("project", "p1");

describe("createProject", () => {
  test("builds project, history and event", () => {
    const r = createProject(input, "/home/u/ls_projects", id, ctx);
    expect(r.project.clonePath).toBe("/home/u/ls_projects/acme/api");
    expect(r.project.createdAt).toEqual(ctx.now);
    expect(r.project.settings).toEqual({
      version: 1,
      value: {
        ...DEFAULT_PROJECT_SETTINGS,
        connection: "conn",
        orchestratorModel: input.orchestratorModel,
      },
    });
    expect(r.history).toEqual({
      version: 1,
      settings: r.project.settings.value,
      changed: [],
      changedAt: ctx.now,
    });
    expect(r.event).toEqual({
      id: ctx.eventId,
      type: "project.added",
      occurredAt: ctx.now,
      projectId: id,
      payload: { repo: { host: "github.com", owner: "acme", name: "api" } },
    });
  });
  test("trailing slash and root", () => {
    expect(createProject(input, "/data/projects/", id, ctx).project.clonePath).toBe(
      "/data/projects/acme/api",
    );
    expect(createProject(input, "/", id, ctx).project.clonePath).toBe("/acme/api");
    expect(clonePathFor("/a", "o", "n")).toBe("/a/o/n");
  });
});

describe("projectHeld", () => {
  test("names every holder by title, else id", () => {
    const holders = [
      { kind: "change", id: "c1", title: "Rate limit" },
      { kind: "shaping", id: "s1" },
    ] as const;
    const error = projectHeld(holders);
    expect(error.code).toBe("project-held");
    expect(error.message).toBe(
      "The project cannot be deleted while work is in progress: change Rate limit, shaping s1",
    );
    expect(error.details).toEqual({ holders });
  });
});
